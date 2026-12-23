#!/usr/bin/env python3
"""
Chronicle — thermal anomalies (NASA FIRMS, worldwide). Every 3 hours: the last five days of VIIRS detections, fetched in world
tiles and reduced to heat sources that appeared in the last 24 h where none had been seen for four days (`firms.Grid`). Each becomes
one `THERMAL_ANOMALY` row (once; sealed rows are never edited): at least 20 MW inside the watch area (`FIRMS_WATCH`, default the
Middle East), 250 MW elsewhere (about 150 a day worldwide). Strong new sources in the watch area also push an alert. Needs `FIRMS_MAP_KEY` (free, from NASA);
without it the worker idles quietly. `FIRMS_AREA="w,s,e,n"` restricts the pull to one box (handy for testing).
"""

import logging
import os
import sys
from datetime import datetime, timezone

import httpx

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import firms
import heathistory
import places
from database import SessionLocal
from models import TelemetryEvent, UniversalNode
from textutil import cap

log = logging.getLogger("chronos.worker.firms")


class _RedactKey(logging.Filter):
    """httpx logs every request URL, and FIRMS wants the map key in the URL: never let it reach the logs."""

    def filter(self, record: logging.LogRecord) -> bool:
        key = os.getenv("FIRMS_MAP_KEY", "").strip()
        if key:
            msg = record.getMessage()
            if key in msg:
                record.msg, record.args = msg.replace(key, "<FIRMS_MAP_KEY>"), ()
        return True


logging.getLogger("httpx").addFilter(_RedactKey())
logging.getLogger("httpcore").addFilter(_RedactKey())

INTERVAL_SECONDS = 3 * 3600
PUSH_MIN_MW = 50.0
PUSH_MAX = 2
_warned = False


def _areas() -> list[str]:
    one = os.getenv("FIRMS_AREA", "").strip()
    return [one] if one else [f"{w},{s},{e},{n}" for w, s, e, n in firms.TILES]


def _pull(key: str, grid: "firms.Grid") -> int:
    """Stream every tile into the grid. A tile that fails is skipped (and logged) unless they all fail."""
    kept, failed = 0, 0
    with httpx.Client(timeout=120.0, headers={"User-Agent": "chronicle/1.3 (+https://chronos-oracle-public.pages.dev)"}) as client:
        for area in _areas():
            try:
                with client.stream("GET", firms.URL.format(key=key, area=area, days=firms.DAYS)) as r:
                    r.raise_for_status()
                    lines = r.iter_lines()
                    head = next(lines, "")
                    if not head.startswith("latitude"):
                        raise RuntimeError(head[:80] or "empty response")
                    kept += grid.add_csv(_chain(head, lines))
            except Exception as e:  # noqa: BLE001 - one bad tile must not lose the rest
                failed += 1
                log.warning("FIRMS tile %s failed: %s: %s", area, type(e).__name__, str(e)[:100])
    if failed == len(_areas()):
        raise RuntimeError("every FIRMS tile failed")
    return kept


def _label(c: dict) -> str:
    place, km = places.nearest(c["lat"], c["lon"])
    label = f"{place.capital}, {place.name}" if place.kind == "country" else place.name
    return f"New heat source near {label} ({km:.0f} km away)" if km > 40 else f"New heat source near {label}"


def _home_heat(everything: list[dict]) -> None:
    """Every new heat source near an opted-in spot, however small (the stored list keeps only the sizeable ones)."""
    import home_alerts
    db = SessionLocal()
    try:
        spot_list = home_alerts.spots(db, "heat")
        if not spot_list:
            return
        items = []
        for c in everything:
            if not home_alerts.within_any(c["lat"], c["lon"], spot_list):
                continue
            eid = f"FIRMS-{c['first']:%Y%m%d}-{c['cell'][0]}_{c['cell'][1]}"
            items.append({"kind": "heat", "id": eid, "lat": c["lat"], "lon": c["lon"], "title": "New heat seen from space", "tag": f"heat-{eid}",
                          "body": cap(firms.plain(c["total_frp"], c["cells"], c["strong"])) + ".", "url": f"/?tab=earth&heat={eid}",
                          "time_ms": int(c["last"].timestamp() * 1000)})
        home_alerts.notify_items(db, items)
    finally:
        db.close()


def _remember(grid: "firms.Grid", stored: list[dict], now: datetime) -> None:
    """Fold this pull into the heat-site memory (repeat-detection spots above the power floor, and every spot of a stored event).
    Never allowed to break ingestion."""
    db = SessionLocal()
    try:
        tracked = {c for cl in stored for c in cl["members"]}
        n = heathistory.record(db, grid.history_cells(tracked), now)
        pruned = heathistory.prune(db, now)
        db.commit()
        log.info("Heat memory: %d spots updated, %d forgotten", n, pruned)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.warning("Heat memory failed: %s: %s", type(e).__name__, str(e)[:120])
    finally:
        db.close()


def _chain(first, rest):
    yield first
    yield from rest


def sync_once() -> int:
    """Record newly appeared heat sources. Returns the number of new rows. Raises on failure."""
    global _warned
    key = os.getenv("FIRMS_MAP_KEY", "").strip()
    if not key:
        if not _warned:
            log.info("FIRMS_MAP_KEY not set — thermal anomaly sense is idle")
            _warned = True
        return 0
    watch = firms.parse_box(os.getenv("FIRMS_WATCH", "").strip() or firms.WATCH_AREA)
    grid = firms.Grid()
    _pull(key, grid)
    now = datetime.now(timezone.utc)
    everything = grid.find_new(now)
    try:
        _home_heat(everything)
    except Exception as e:  # noqa: BLE001 - alerts must never break ingestion
        log.warning("Home heat alerts failed: %s", type(e).__name__)
    # the full picture lives in memory only (the "show small ones" view); the database keeps just the sizeable ones below
    firms.store_snapshot([{
        "id": f"FIRMS-{c['first']:%Y%m%d}-{c['cell'][0]}_{c['cell'][1]}", "lat": round(c["lat"], 3), "lon": round(c["lon"], 3), "mw": round(c["total_frp"], 1),
        "strong": bool(c["strong"]), "detections": c["detections"], "last": c["last"], "name": _label(c)} for c in everything])
    clusters = [c for c in everything
                if c["total_frp"] >= (firms.MIN_TOTAL_MW if firms.in_box(c["lat"], c["lon"], watch) else firms.GLOBAL_MIN_TOTAL_MW)]
    clusters = sorted(clusters, key=lambda c: -c["total_frp"])[:firms.MAX_PER_CYCLE]
    _remember(grid, clusters, now)  # the long memory: which spots keep burning and which lit up once
    if not clusters:
        return 0

    db = SessionLocal()
    try:
        if not db.get(UniversalNode, "EARTH"):
            db.add(UniversalNode(node_id="EARTH", name="Earth", node_type="nested_system", parent_node_id="SOL"))
            db.flush()
        wanted = {f"FIRMS-{c['first']:%Y%m%d}-{c['cell'][0]}_{c['cell'][1]}": c for c in clusters}
        known = {row[0] for row in db.query(TelemetryEvent.event_id).filter(TelemetryEvent.event_id.in_(list(wanted)))}
        fresh = []
        for eid, c in wanted.items():
            if eid in known:
                continue
            c["name"], c["id"] = _label(c)[:128], eid
            db.add(TelemetryEvent(
                event_id=eid, node_id="EARTH", timestamp=c["last"], event_type="THERMAL_ANOMALY", magnitude=round(c["total_frp"], 1), unit="MW",
                raw_value=float(c["detections"]), latitude=round(c["lat"], 4), longitude=round(c["lon"], 4), sub_definition=c["name"],
                event_subtype="new heat source", data_source="NASA FIRMS (VIIRS)", is_critical=bool(c["strong"])))
            fresh.append(c)
        db.commit()
        if fresh:
            log.info("Logged %d new thermal anomalies", len(fresh))
            _push(db, [c for c in fresh if c["strong"] and c["total_frp"] >= PUSH_MIN_MW and firms.in_box(c["lat"], c["lon"], watch)
                       and now - c["last"] <= firms.NEW_WINDOW][:PUSH_MAX])
        return len(fresh)
    finally:
        db.close()


def _push(db, loud: list[dict]) -> None:
    if not loud:
        return
    import push
    from models import PushSubscription
    try:
        subs = db.query(PushSubscription).filter(PushSubscription.anomalies.isnot(False)).all()
        for c in loud:
            if subs:
                push.send_to(db, subs, {"title": c["name"].replace("New heat source", "New heat from space", 1), "tag": f"heat-{c['id']}",
                                        "body": cap(firms.plain(c["total_frp"], c["cells"], c["strong"])) + ".",
                                        "url": f"/?tab=earth&heat={c['id']}", "timestamp": int(c["last"].timestamp() * 1000),
                                        "actions": [{"action": "show", "title": "Show on globe"}], "vibrate": [200, 100, 200]})
                subs = db.query(PushSubscription).filter(PushSubscription.anomalies.isnot(False)).all()
    except Exception as e:  # noqa: BLE001
        log.warning("Thermal push failed: %s", type(e).__name__)


if __name__ == "__main__":
    import time
    logging.basicConfig(level=logging.INFO)
    while True:
        try:
            sync_once()
        except Exception as e:
            log.warning("FIRMS sync failed: %s", e)
        time.sleep(INTERVAL_SECONDS)
