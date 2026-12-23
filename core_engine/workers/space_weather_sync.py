#!/usr/bin/env python3
"""
Chronicle — space weather ingestion (NOAA SWPC, public JSON, no key).

Stores what the Sun and the magnetosphere did as telemetry events, so it lands in the Chronicle, the Raw tab and exports
like every other sense:
  GEOMAGNETIC_KP  one row per 3-hour planetary Kp reading (node EARTH); Kp ≥ 5 is a geomagnetic storm (G1+)
  SOLAR_FLARE     one row per GOES X-ray flare of class C or stronger (node SOL), magnitude = peak flux in W/m²
M5+ and X-class flares and Kp ≥ 5 storms are pushed to subscribers (never for anything older than 3 hours).
"""

import logging
import os
import sys
import time
from datetime import datetime, timedelta, timezone

import httpx

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import dbsleep
import spaceweather
from database import SessionLocal
from models import TelemetryEvent, UniversalNode
from textutil import cap

log = logging.getLogger("chronos.worker.spaceweather")

INTERVAL_SECONDS = 5 * 60
KP_URL = spaceweather.URL
FLARE_URL = "https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json"
HEADERS = {"User-Agent": "chronicle/1.3 (+https://chronos-oracle-public.pages.dev)"}
PUSH_MAX_AGE = timedelta(hours=3)
_loud_stored: set[str] = set()  # strong flares and storms already recorded (dbsleep.py)


def _t(text) -> datetime:
    dt = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    return dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def flare_loud(flare_class: str) -> bool:
    """M5 and above (including every X-class flare) is worth waking someone for."""
    try:
        return flare_class[:1] == "X" or (flare_class[:1] == "M" and float(flare_class[1:]) >= 5.0)
    except ValueError:
        return False


def flare_gloss(flare_class: str) -> str:
    letter = flare_class[:1]
    return {"X": "an X-class flare, the strongest category: can cause radio blackouts on the sunlit side of Earth",
            "M": "an M-class flare: medium strength, can cause brief radio blackouts near the poles",
            "C": "a C-class flare: small, no noticeable effect on Earth"}.get(letter, "a minor flare")


def _flares(rows: list) -> list[dict]:
    out = []
    for r in rows or []:
        cls = str(r.get("max_class") or "")
        if cls[:1] not in ("C", "M", "X") or not r.get("max_time"):
            continue
        out.append({"id": f"GOES-{r.get('satellite', '?')}-{r.get('begin_time') or r['max_time']}", "when": _t(r["max_time"]),
                    "class": cls, "flux": r.get("max_xrlong")})
    return out


def sync_once() -> int:
    """Ingest new Kp readings and flares. Returns the number of new rows. Raises if both feeds fail."""
    fetched, errors = {}, 0
    for name, url in (("kp", KP_URL), ("flares", FLARE_URL)):
        try:
            r = httpx.get(url, timeout=15.0, headers=HEADERS)
            r.raise_for_status()
            fetched[name] = r.json()
        except Exception as e:
            errors += 1
            log.warning("SWPC %s fetch failed: %s", name, type(e).__name__)
    if errors == 2:
        raise RuntimeError("NOAA SWPC unreachable")
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=2)

    readings = [x for x in spaceweather.parse_all(fetched.get("kp") or []) if _t(x["time"]) >= cutoff]
    flares = [f for f in _flares(fetched.get("flares") or []) if f["when"] >= cutoff]
    loud_now = ({f"KP-{x['time']}-{x['kp']}" for x in readings if x["kp"] >= 5 and now - _t(x["time"]) <= PUSH_MAX_AGE}
                | {f["id"] for f in flares if flare_loud(f["class"]) and now - f["when"] <= PUSH_MAX_AGE})
    if not dbsleep.due("spacewx") and loud_now <= _loud_stored:
        return 0  # quiet sun: leave the database asleep until the next window

    db = SessionLocal()
    try:
        for node_id, name, ntype, parent in (("EARTH", "Earth", "nested_system", "SOL"),):
            if not db.get(UniversalNode, node_id):
                db.add(UniversalNode(node_id=node_id, name=name, node_type=ntype, parent_node_id=parent))
        db.flush()
        loud: list[tuple[int, str, str, str, int]] = []  # (priority, title, body, tag, ms); lower priority number = more important
        new = 0

        ids = {f"KP-{_t(x['time']):%Y%m%dT%H%M}": x for x in readings}
        known = {row[0]: row[1] for row in db.query(TelemetryEvent.event_id, TelemetryEvent.magnitude).filter(TelemetryEvent.event_id.in_(list(ids)))} if ids else {}
        for eid, x in ids.items():
            when = _t(x["time"])
            if eid in known:
                if known[eid] != x["kp"]:  # NOAA revises the newest reading as the window fills
                    db.query(TelemetryEvent).filter(TelemetryEvent.event_id == eid).update({"magnitude": x["kp"], "sub_definition": x["scale"],
                                                                                             "is_critical": x["kp"] >= 5})
                continue
            db.add(TelemetryEvent(event_id=eid, node_id="EARTH", timestamp=when, event_type="GEOMAGNETIC_KP", magnitude=x["kp"], unit="Kp",
                                  sub_definition=x["scale"], data_source="NOAA-SWPC", is_critical=x["kp"] >= 5))
            new += 1
            if x["kp"] >= 5 and now - when <= PUSH_MAX_AGE:
                loud.append((1, f"Geomagnetic storm · Kp {x['kp']:.0f}", f"{x['scale']}: aurora may be visible at lower latitudes than usual.", eid, int(when.timestamp() * 1000)))

        known_f = {row[0] for row in db.query(TelemetryEvent.event_id).filter(TelemetryEvent.event_id.in_([f["id"] for f in flares]))} if flares else set()
        for f in flares:
            if f["id"] in known_f:
                continue
            db.add(TelemetryEvent(event_id=f["id"], node_id="SOL", timestamp=f["when"], event_type="SOLAR_FLARE", raw_value=f["flux"], unit="W/m2",
                                  sub_definition=f"{f['class']} flare", event_subtype=f"flare {f['class'][:1].lower()}", data_source="NOAA-GOES",
                                  is_critical=flare_loud(f["class"])))
            new += 1
            if flare_loud(f["class"]) and now - f["when"] <= PUSH_MAX_AGE:
                loud.append((0 if f['class'][:1] == 'X' else 2, f"Solar flare · {f['class']}", f"{cap(flare_gloss(f['class']))}.", f["id"], int(f["when"].timestamp() * 1000)))
        db.commit()
        _loud_stored.clear()
        _loud_stored.update(loud_now)
        dbsleep.done("spacewx")

        if loud:
            import push
            from models import PushSubscription
            try:
                subs = db.query(PushSubscription).all()
                for _, title, body, tag, ms in sorted(loud)[:3]:
                    if subs:
                        push.send_to(db, subs, {"title": title, "body": body, "tag": f"space-{tag}", "url": "/?tab=earth&layer=field", "timestamp": ms,
                                                "actions": [{"action": "show", "title": "See the magnetosphere"}]})
                        subs = db.query(PushSubscription).all()
            except Exception as e:
                log.warning("Space weather push failed: %s", type(e).__name__)
        if new:
            log.info("Logged %d space weather events", new)
        return new
    finally:
        db.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    while True:
        try:
            sync_once()
        except Exception as e:
            log.warning("Space weather sync failed: %s", e)
        time.sleep(INTERVAL_SECONDS)
