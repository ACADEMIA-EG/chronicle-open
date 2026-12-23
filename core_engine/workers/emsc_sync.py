#!/usr/bin/env python3
"""
Chronicle — EMSC seismic pipeline (second quake source, alongside USGS).

EMSC (European-Mediterranean Seismological Centre) is the fastest catalogue for Europe, North Africa and the Middle
East, and labels blasts/induced events from national networks that USGS often never sees. Each event is stored as
`data_source='EMSC'`; one the USGS feed already has (origin within 60 s and 100 km) is skipped so the globe and the
alerts never double-count. A natural-looking EMSC event is held back for NATURAL_HOLD_S so USGS has time to publish
its copy first; anything EMSC says is NOT a natural earthquake is ingested and alerted at once.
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

log = logging.getLogger("chronos.worker.emsc")

INTERVAL_SECONDS = 120  # heartbeat
FAST_INTERVAL_SECONDS = 30  # capture rate while a damaging quake or a blast is fresh (cadence.py)
FEED = "https://www.seismicportal.eu/fdsnws/event/1/query"
LIMIT = 200  # ~ the last few hours; a longer outage only loses small European events, never USGS-covered ones
NATURAL_HOLD_S = 600
PUSH_MAX_AGE_S = 90 * 60  # never alert on backfilled history
MIN_NATURAL_MAG = 2.0  # keeps the free database lean; blasts and other non-earthquakes are kept at any size


_stored: set[str] = set()  # ids already dealt with (dbsleep.py)


def next_interval() -> float:
    return cadence.interval("seismic", INTERVAL_SECONDS, FAST_INTERVAL_SECONDS)


def _parse_time(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(timezone.utc)


def _aware(ts: datetime) -> datetime:
    return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)


def _settled(ids: set[str]) -> None:
    global _stored
    _stored = ids
    dbsleep.done("emsc")


def sync_once() -> int:
    """Ingest recent EMSC events not already known. Returns the number of new events. Raises on failure."""
    response = httpx.get(FEED, params={"format": "json", "limit": LIMIT, "orderby": "time"}, timeout=20.0)
    response.raise_for_status()
    features = response.json().get("features", [])
    if not features:
        return 0
    now = datetime.now(timezone.utc)

    parsed = []
    for f in features:
        p = f.get("properties") or {}
        unid = p.get("unid") or f.get("id")
        if not unid or p.get("lat") is None or p.get("lon") is None or not p.get("time"):
            continue
        kind = seismic.emsc_kind(p.get("evtype"))
        when = _parse_time(p["time"])
        if not seismic.is_anomaly(kind):
            if (p.get("mag") or 0) < MIN_NATURAL_MAG or (now - when).total_seconds() < NATURAL_HOLD_S:
                continue  # too small to keep, or held so USGS can publish its copy first
        parsed.append({"id": f"EMSC-{unid}", "when": when, "lat": p["lat"], "lon": p["lon"], "depth": p.get("depth"),
                       "mag": p.get("mag"), "place": (p.get("flynn_region") or "Unknown").title(), "kind": kind})
    if not parsed:
        return 0
    if not dbsleep.due("emsc") and not any(dbsleep.quake_cannot_wait(e["mag"], e["kind"], e["lat"], e["lon"])
                                           for e in parsed if e["id"] not in _stored):
        return 0  # nothing new that anyone is waiting for: leave the database asleep until the next window
    ids = {e["id"] for e in parsed}

    db = SessionLocal()
    try:
        if not db.get(UniversalNode, "EARTH"):
            db.add(UniversalNode(node_id="EARTH", name="Earth", node_type="nested_system", parent_node_id="SOL"))
            db.flush()

        known = {row[0] for row in db.query(TelemetryEvent.event_id).filter(TelemetryEvent.event_id.in_([e["id"] for e in parsed]))}
        parsed = [e for e in parsed if e["id"] not in known]
        if not parsed:
            _settled(ids)
            return 0
        lo = min(e["when"] for e in parsed) - timedelta(seconds=60)
        hi = max(e["when"] for e in parsed) + timedelta(seconds=60)
        existing = [(_aware(r.timestamp), r.latitude, r.longitude) for r in db.query(TelemetryEvent).filter(
            TelemetryEvent.event_type == "SEISMIC_EVENT", TelemetryEvent.timestamp >= lo, TelemetryEvent.timestamp <= hi)]

        fresh = []
        for e in parsed:
            if any(seismic.same_event(e["when"], e["lat"], e["lon"], t, la, lo_) for t, la, lo_ in existing):
                continue
            db.add(TelemetryEvent(
                event_id=e["id"], node_id="EARTH", timestamp=e["when"], event_type="SEISMIC_EVENT",
                magnitude=e["mag"], latitude=e["lat"], longitude=e["lon"], depth_km=e["depth"], data_source="EMSC",
                sub_definition=e["place"][:128], event_subtype=e["kind"][:48],
                is_critical=(e["mag"] or 0) >= 6.0 or seismic.is_anomaly(e["kind"]),
            ))
            existing.append((e["when"], e["lat"], e["lon"]))  # also dedupes within this batch
            fresh.append(e)
        db.commit()
        _settled(ids)

        if fresh:
            log.info("Logged %d new EMSC events", len(fresh))
            if any((e["mag"] or 0) >= 6.0 or seismic.is_anomaly(e["kind"]) for e in fresh):
                cadence.escalate("seismic", "M6+ quake or anomalous event just ingested")
            recent = [{"id": e["id"], "mag": e["mag"], "place": e["place"], "time_ms": int(e["when"].timestamp() * 1000),
                       "kind": e["kind"], "depth_km": e["depth"], "lat": e["lat"], "lon": e["lon"]}
                      for e in fresh if (now - e["when"]).total_seconds() <= PUSH_MAX_AGE_S]
            if recent:
                from push import notify_quakes
                try:
                    notify_quakes(db, recent)
                except Exception as ex:  # alerts must never break ingestion
                    log.warning("Quake push failed: %s", type(ex).__name__)
        return len(fresh)
    finally:
        db.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    while True:
        try:
            sync_once()
        except Exception as e:
            log.warning("EMSC sync failed: %s", e)
        time.sleep(INTERVAL_SECONDS)
