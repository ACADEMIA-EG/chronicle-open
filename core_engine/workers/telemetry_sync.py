#!/usr/bin/env python3
"""
Chronicle — Live Telemetry Sync Worker
Live ISS position/velocity from wheretheiss.at.
"""

import logging
import os
import sys
import time
import uuid
from collections import deque
from datetime import datetime, timedelta, timezone

import httpx

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import cadence
import dbsleep
from database import SessionLocal
from models import SdrPass, TelemetryEvent, UniversalNode

log = logging.getLogger("chronos.worker.iss")

INTERVAL_SECONDS = 30  # heartbeat while nothing is happening (the position is smooth: 30 s is ~230 km of track)
FAST_INTERVAL_SECONDS = 5  # capture rate during a ground-station pass or an engine burn (cadence.py)
BURN_KM_PER_PING = 0.6  # orbital altitude swings at most ~0.2 km per 30 s; more than this is a powered change
ISS_URL = "https://api.wheretheiss.at/v1/satellites/25544"
# Heartbeat pings every 30 s (~2.9k/day; far more during escalations); keep only a rolling window.
PING_RETENTION = timedelta(hours=24)
_PRUNE_EVERY = 120  # syncs (~1h at the heartbeat)
_sync_count = 0
_live: dict | None = None
_pending: deque[dict] = deque(maxlen=3000)  # readings not stored yet; bounded in case the database is away for a day
_windows: list[tuple[datetime, datetime]] = []  # upcoming ISS passes, as of the last store


def next_interval() -> float:
    return cadence.interval("iss", INTERVAL_SECONDS, FAST_INTERVAL_SECONDS)


def latest() -> dict | None:
    """The newest reading, straight from memory: {altitude, latitude, longitude, velocity, at}. None until the first one of this process."""
    return _live


def _watch(prev_alt: float | None, new_alt: float | None, in_pass: bool) -> None:
    """Switch to the capture rate during a ground-station pass or an engine burn."""
    if prev_alt is not None and new_alt is not None and abs(new_alt - prev_alt) > BURN_KM_PER_PING and cadence.interval("iss", 30, 5) >= 30:
        cadence.escalate("iss", f"altitude changed {new_alt - prev_alt:+.2f} km between pings", 20 * 60)
    if in_pass:
        cadence.escalate("iss", "ISS inside a ground-station pass window", 120)


def _naive(t: datetime) -> datetime:
    return t.astimezone(timezone.utc).replace(tzinfo=None) if t.tzinfo else t


def sync_once() -> None:
    """Fetch live ISS telemetry. Raises on failure."""
    global _live
    response = httpx.get(ISS_URL, timeout=15.0, follow_redirects=True)
    response.raise_for_status()
    data = response.json()
    now = datetime.now(timezone.utc)
    prev = _live
    _live = {"altitude": data.get("altitude"), "latitude": data.get("latitude"), "longitude": data.get("longitude"),
             "velocity": data.get("velocity"), "at": now}
    _pending.append(_live)
    if not dbsleep.due("iss"):  # keep the reading; the database takes the whole batch when the next window opens
        t = _naive(now)
        _watch(prev and prev["altitude"], _live["altitude"], any(a <= t <= b for a, b in _windows))
        return
    _store()


def flush() -> None:
    """Write what is waiting (shutdown)."""
    if _pending:
        _store()


def _store() -> None:
    """Write every reading gathered since the last time, in one go."""
    global _sync_count, _windows
    batch = list(_pending)
    newest = batch[-1]
    db = SessionLocal()
    try:
        iss = db.get(UniversalNode, "ISS")
        if not iss:
            iss = UniversalNode(
                node_id="ISS", name="ISS (Zarya)", node_type="signal_emitting_kinetic_node",
                parent_node_id="EARTH", signal_frequency_mhz=145.8,
            )
            db.add(iss)
        now = newest["at"]
        naive = _naive(now)
        passes = db.query(SdrPass.aos, SdrPass.los).filter(SdrPass.node_id == "ISS", SdrPass.los >= naive).all()
        _windows = [(_naive(a), _naive(b)) for a, b in passes]
        _watch(batch[-2]["altitude"] if len(batch) > 1 else iss.altitude_km, newest["altitude"], any(a <= naive <= b for a, b in _windows))
        if newest["altitude"] is not None:
            iss.altitude_km = newest["altitude"]
        iss.latitude, iss.longitude = newest["latitude"], newest["longitude"]

        db.add_all(TelemetryEvent(
            event_id=str(uuid.uuid4()),
            node_id="ISS",
            timestamp=p["at"],
            event_type="TELEMETRY_PING",
            magnitude=p["velocity"],  # km/h
            latitude=p["latitude"],
            longitude=p["longitude"],
            depth_km=p["altitude"],
            data_source="API-wheretheiss.at",
        ) for p in batch)

        _sync_count += 1
        if dbsleep.enabled() or _sync_count % _PRUNE_EVERY == 1:
            cutoff = datetime.now(timezone.utc) - PING_RETENTION
            pruned = (db.query(TelemetryEvent)
                      .filter(TelemetryEvent.event_type == "TELEMETRY_PING", TelemetryEvent.timestamp < cutoff)
                      .delete(synchronize_session=False))
            if pruned:
                log.info("Pruned %d old ISS pings", pruned)
        db.commit()
        for _ in batch:  # only what was written: a failed commit keeps the readings for the next try
            _pending.popleft()
        dbsleep.done("iss")
    finally:
        db.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    while True:
        try:
            sync_once()
        except Exception as e:
            log.warning("ISS sync failed: %s", e)
        time.sleep(INTERVAL_SECONDS)
