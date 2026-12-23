"""
CHRONICLE — what a new heat source turned out to be, learned from how it behaves afterwards.

A satellite sees heat, not its cause. But behaviour over days tells a lot: a gas flare or furnace burns at the same ~5 km spot night after
night; a blast or a strike lights up once and is gone; a wildfire burns for days and then dies; a seismic network that logged an explosion
there at the same time makes a blast more likely. This module keeps a compact memory of the spots (`HeatSite`: first/last seen, how many
separate days, how strong) and turns it into an honest label per event. Labels say "consistent with"; heat alone never proves a cause, and a
new flare looks exactly like a blast until it keeps burning.
"""
from datetime import datetime, timedelta, timezone

from sqlalchemy import tuple_
from sqlalchemy.orm import Session

import firms
import seismic
from models import HeatSite, TelemetryEvent

PERSISTENT_DAYS = 10   # separate days burning, over at least PERSISTENT_SPAN days: a steady source
PERSISTENT_SPAN = 14
LONG_DAYS = 5          # burning this many separate days: sustained, not a single flash
QUIET_DAYS = 3         # this long without a detection and an event counts as over
KEEP_DAYS = 120        # spots not seen for this long are forgotten
SEISMIC_WINDOW = timedelta(hours=6)
SEISMIC_BOX_DEG = 0.6  # ~65 km: a seismic location is rarely better than that
_CHUNK = 400


def _utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# ─── remembering ──────────────────────────────────────────────────────────────────────────────────────────────────────

def record(db: Session, cells: list[dict], now: datetime) -> int:
    """Fold one pull's `Grid.history_cells()` into the memory. Overlapping pulls are safe: a day is counted once (only days after the last
    one counted are added). Returns the number of spots touched."""
    if not cells:
        return 0
    keys = [c["cell"] for c in cells]
    existing: dict[tuple[int, int], HeatSite] = {}
    for i in range(0, len(keys), _CHUNK):
        for row in db.query(HeatSite).filter(tuple_(HeatSite.cell_y, HeatSite.cell_x).in_(keys[i:i + _CHUNK])).all():
            existing[(row.cell_y, row.cell_x)] = row
    for c in cells:
        days = c["days"]
        row = existing.get(c["cell"])
        if row is None:
            db.add(HeatSite(cell_y=c["cell"][0], cell_x=c["cell"][1], lat=round(c["lat"], 4), lon=round(c["lon"], 4), first_seen=c["first"], last_seen=c["last"],
                            days_seen=max(1, len(days)), last_day=days[-1] if days else None, max_frp=c["max_frp"], recent_frp=round(c["mean_frp"], 1),
                            tracked=bool(c["tracked"])))
            continue
        new_days = [d for d in days if d > (row.last_day or 0)]
        if new_days:
            row.days_seen = (row.days_seen or 0) + len(new_days)
            row.last_day = new_days[-1]
        row.first_seen = min(_utc(row.first_seen), c["first"])
        row.last_seen = max(_utc(row.last_seen), c["last"])
        row.max_frp = max(row.max_frp or 0.0, c["max_frp"])
        row.recent_frp = round(c["mean_frp"], 1)
        row.tracked = bool(row.tracked) or bool(c["tracked"])
    db.flush()
    return len(cells)


def prune(db: Session, now: datetime) -> int:
    return db.query(HeatSite).filter(HeatSite.last_seen < now - timedelta(days=KEEP_DAYS)).delete(synchronize_session=False)


# ─── judging ──────────────────────────────────────────────────────────────────────────────────────────────────────────

def classify(days_seen: int, first_seen: datetime, last_seen: datetime, now: datetime, seismic_nearby: bool = False) -> dict:
    """{verdict, label, plain, days_seen, first_seen, last_seen, evidence}. The verdict is a behaviour, never a cause."""
    first, last = _utc(first_seen), _utc(last_seen)
    age = max(0.0, (now - first).total_seconds() / 86400)
    quiet = max(0.0, (now - last).total_seconds() / 86400)
    evidence = [f"seen on {days_seen} separate day{'s' if days_seen != 1 else ''}, first {age:.0f} day{'s' if round(age) != 1 else ''} ago",
                "still burning" if quiet < 1 else f"quiet for {quiet:.0f} day{'s' if round(quiet) != 1 else ''}"]
    if seismic_nearby:
        evidence.append("a seismic network logged an explosion-type event nearby at about the same time")

    if days_seen >= PERSISTENT_DAYS and age >= PERSISTENT_SPAN:
        v, label, plain = ("persistent", "Persistent heat source",
                           f"It has burned on {days_seen} separate days over {age:.0f} days: a steady source such as a gas flare, an industrial furnace or a long-lived fire, not a one-off event.")
    elif days_seen >= LONG_DAYS:
        v, label, plain = ("long-burning", "Long-burning",
                           f"It has burned on {days_seen} separate days so far: more like a sustained fire or a newly lit flare than a single blast.")
    elif quiet >= QUIET_DAYS and days_seen <= 1:
        if seismic_nearby:
            v, label, plain = ("blast-like", "Blast-like",
                               f"It lit up once and has been quiet for {quiet:.0f} days, and a seismic network recorded an explosion-type event there at about the same time: consistent with a blast. Still not proof.")
        else:
            v, label, plain = ("one-off", "One-off flash",
                               f"It lit up once and has been quiet for {quiet:.0f} days: consistent with a short event such as a blast, a strike or a brief burn. Heat alone cannot say which.")
    elif quiet >= QUIET_DAYS:
        v, label, plain = ("brief", "Brief event",
                           f"It burned on {days_seen} separate days and then went out: a short fire or short-lived event, too brief to be a regular flare.")
    else:
        v, label, plain = ("watching", "Still being watched",
                           f"First seen {age:.0f} day{'s' if round(age) != 1 else ''} ago on {days_seen} day{'s' if days_seen != 1 else ''}. It takes about {QUIET_DAYS} quiet days (or {LONG_DAYS}+ burning days) before we say what it behaves like.")
    return {"verdict": v, "label": label, "plain": plain, "days_seen": days_seen, "first_seen": first.isoformat(), "last_seen": last.isoformat(), "evidence": evidence}


def _neighbours(lat: float, lon: float) -> list[tuple[int, int]]:
    y, x = firms._cell(lat, lon)
    return [(y + dy, x + dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1)]


def verdicts(db: Session, anomalies: list[dict], now: datetime | None = None) -> dict[str, dict]:
    """event id → classification, for new-heat events ({id, latitude, longitude}). Events with no memory yet (older than the feature) get none."""
    now = now or datetime.now(timezone.utc)
    if not anomalies:
        return {}
    wanted = {k for a in anomalies for k in _neighbours(a["latitude"], a["longitude"])}
    sites: dict[tuple[int, int], HeatSite] = {}
    keys = sorted(wanted)
    for i in range(0, len(keys), _CHUNK):
        for row in db.query(HeatSite).filter(tuple_(HeatSite.cell_y, HeatSite.cell_x).in_(keys[i:i + _CHUNK])).all():
            sites[(row.cell_y, row.cell_x)] = row
    found = {}
    for a in anomalies:
        near = [sites[k] for k in _neighbours(a["latitude"], a["longitude"]) if k in sites and sites[k].tracked]
        if near:
            found[a["id"]] = near
    if not found:
        return {}
    first_all = min(_utc(r.first_seen) for rows in found.values() for r in rows)
    blasts = []
    for e in (db.query(TelemetryEvent).filter(TelemetryEvent.event_type == "SEISMIC_EVENT", TelemetryEvent.event_subtype.isnot(None),
                                                TelemetryEvent.timestamp >= first_all - SEISMIC_WINDOW).all()):
        if seismic.is_anomaly(e.event_subtype) and seismic.classify(e.event_subtype) == "High-Energy_Kinetic_Pulse" and e.latitude is not None and e.longitude is not None:
            blasts.append((_utc(e.timestamp), e.latitude, e.longitude))
    out = {}
    for a in anomalies:
        rows = found.get(a["id"])
        if not rows:
            continue
        first = min(_utc(r.first_seen) for r in rows)
        last = max(_utc(r.last_seen) for r in rows)
        near_blast = any(abs((t - first).total_seconds()) <= SEISMIC_WINDOW.total_seconds() and abs(la - a["latitude"]) <= SEISMIC_BOX_DEG
                         and abs(lo - a["longitude"]) <= SEISMIC_BOX_DEG for t, la, lo in blasts)
        out[a["id"]] = classify(max(r.days_seen or 1 for r in rows), first, last, now, near_blast)
    return out
