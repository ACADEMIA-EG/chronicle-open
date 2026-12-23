#!/usr/bin/env python3
"""
Chronicle — USGS Seismic Pipeline
Pipes live USGS earthquake data into the database and fires push alerts
for newly-seen quakes.
"""

import logging
import os
import sys
import time
from datetime import datetime, timedelta, timezone

import httpx

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import cadence
import dbsleep
import seismic
from database import SessionLocal
from models import TelemetryEvent, UniversalNode

log = logging.getLogger("chronos.worker.usgs")

INTERVAL_SECONDS = 60  # heartbeat: the feed refreshes every minute; a 304 costs almost nothing
FAST_INTERVAL_SECONDS = 20  # capture rate while a damaging quake or a blast is fresh (cadence.py)
FEED = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/{}.geojson"
USGS_URL = FEED.format("all_hour")
CATCHUP_AFTER_S = 45 * 60  # if we were away longer than the hour feed covers, read the day feed once

_state: dict = {"last_ok": None, "etag": {}, "stored": set()}  # stored: ids of the feed's quakes already dealt with


def next_interval() -> float:
    return cadence.interval("seismic", INTERVAL_SECONDS, FAST_INTERVAL_SECONDS)


def _can_wait(features: list[dict]) -> bool:
    """Nothing in the feed is new, or only small events nobody is alerted about: leave the database asleep (dbsleep.py)."""
    if dbsleep.due("usgs"):
        return False
    for q in features:
        if q.get("id") in _state["stored"]:
            continue
        p = q.get("properties") or {}
        lon, lat = ((q.get("geometry") or {}).get("coordinates") or [None, None])[:2]
        if dbsleep.quake_cannot_wait(p.get("mag"), p.get("type"), lat, lon):
            return False
    return True


def sync_once() -> int:
    """Ingest the last hour of quakes. Returns count of new events. Raises on failure."""
    now = time.time()
    last = _state["last_ok"]
    feed = "all_day" if last is None or now - last > CATCHUP_AFTER_S else "all_hour"
    headers = {"If-Modified-Since": _state["etag"][feed]} if feed in _state["etag"] else {}
    response = httpx.get(FEED.format(feed), headers=headers, timeout=15.0)
    if response.status_code == 304:  # nothing new since the last poll
        _state["last_ok"] = now
        return 0
    response.raise_for_status()
    _state["last_ok"] = now
    modified = (getattr(response, "headers", None) or {}).get("Last-Modified")
    features = response.json().get("features", [])
    if not features:
        return 0
    if _can_wait(features):
        _state["etag"].pop(feed, None)  # a later "not modified" must not hide the quakes left waiting
        return 0
    if modified and not dbsleep.enabled():
        _state["etag"][feed] = modified

    db = SessionLocal()
    try:
        if not db.get(UniversalNode, "EARTH"):
            db.add(UniversalNode(node_id="EARTH", name="Earth", node_type="nested_system", parent_node_id="SOL"))
            db.flush()

        ids = [q.get("id") for q in features if q.get("id")]
        known = {row[0] for row in db.query(TelemetryEvent.event_id).filter(TelemetryEvent.event_id.in_(ids))}

        # An EMSC event (ingested straight away when it is a blast) that USGS now also reports is one event, not two.
        times = [q["properties"]["time"] for q in features if (q.get("properties") or {}).get("time")]
        emsc = []
        if times:
            lo = datetime.fromtimestamp(min(times) / 1000.0, tz=timezone.utc) - timedelta(seconds=60)
            hi = datetime.fromtimestamp(max(times) / 1000.0, tz=timezone.utc) + timedelta(seconds=60)
            emsc = [(r.timestamp if r.timestamp.tzinfo else r.timestamp.replace(tzinfo=timezone.utc), r.latitude, r.longitude)
                    for r in db.query(TelemetryEvent).filter(TelemetryEvent.data_source == "EMSC", TelemetryEvent.timestamp >= lo,
                                                             TelemetryEvent.timestamp <= hi)]

        new_quakes = []
        for quake in features:
            event_id = quake.get("id")
            if not event_id or event_id in known:
                continue
            props = quake.get("properties") or {}
            lon, lat, depth = ((quake.get("geometry") or {}).get("coordinates") or [None, None, None])[:3]
            time_ms = props.get("time") or int(time.time() * 1000)
            when = datetime.fromtimestamp(time_ms / 1000.0, tz=timezone.utc)
            if any(seismic.same_event(when, lat, lon, t, la, lo_) for t, la, lo_ in emsc):
                continue
            db.add(TelemetryEvent(
                event_id=event_id,
                node_id="EARTH",
                timestamp=when,
                event_type="SEISMIC_EVENT",
                magnitude=props.get("mag"),
                latitude=lat,
                longitude=lon,
                depth_km=depth,
                data_source="USGS",
                sub_definition=(props.get("place") or "Unknown")[:128],
                event_subtype=(props.get("type") or "earthquake")[:48],
                is_critical=(props.get("mag") or 0) >= 6.0 or seismic.is_anomaly(props.get("type")),
            ))
            new_quakes.append({"id": event_id, "mag": props.get("mag"), "place": props.get("place"), "time_ms": time_ms,
                               "kind": props.get("type"), "depth_km": depth, "lat": lat, "lon": lon})
        db.commit()
        _state["stored"] = set(ids)
        dbsleep.refresh_interest(db)
        dbsleep.done("usgs")

        if new_quakes:
            log.info("Logged %d new seismic events", len(new_quakes))
            if any((q["mag"] or 0) >= 6.0 or seismic.is_anomaly(q["kind"]) for q in new_quakes):
                cadence.escalate("seismic", "M6+ quake or anomalous event just ingested")
            from push import notify_quakes
            try:
                notify_quakes(db, new_quakes)
            except Exception as e:  # alerts must never break ingestion
                log.warning("Quake push failed: %s", type(e).__name__)
        return len(new_quakes)
    finally:
        db.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    while True:
        try:
            sync_once()
        except Exception as e:
            log.warning("USGS sync failed: %s", e)
        time.sleep(INTERVAL_SECONDS)
