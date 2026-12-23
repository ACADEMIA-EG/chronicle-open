#!/usr/bin/env python3
"""
Chronicle — global hazards ingestion (GDACS: cyclones, floods, volcanoes, droughts, wildfires, worldwide).

Every 30 minutes: current events from the last 12 days; each new advisory (episode) becomes one `GLOBAL_HAZARD` row, so a
cyclone's track is its rows in time order and nothing sealed in the Chronicle is ever edited. A hazard's first advisory pushes
an alert to subscribers when it is Red (any kind) or an Orange tropical cyclone.
"""

import logging
import os
import sys
import time
from datetime import datetime, timedelta, timezone

import httpx

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import hazards
from database import SessionLocal
from models import TelemetryEvent, UniversalNode
from textutil import cap

log = logging.getLogger("chronos.worker.hazards")

INTERVAL_SECONDS = 30 * 60
FEED = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH"
LOOKBACK_DAYS = 12
PUSH_MAX_AGE = timedelta(hours=12)


def sync_once() -> int:
    """Ingest new advisories. Returns the number of new rows. Raises on failure."""
    today = datetime.now(timezone.utc)
    r = httpx.get(FEED, timeout=30.0, headers={"User-Agent": "chronicle/1.3 (+https://chronos-oracle-public.pages.dev)"}, params={
        "eventlist": ";".join(hazards.KINDS), "fromdate": (today - timedelta(days=LOOKBACK_DAYS)).strftime("%Y-%m-%d"),
        "todate": today.strftime("%Y-%m-%d"), "alertlevel": "Green;Orange;Red"})
    r.raise_for_status()
    if getattr(r, "status_code", 200) == 204 or not getattr(r, "content", b"x").strip():  # GDACS answers 204/empty when it has nothing (or rejects the query): no data this round, not an error
        return 0
    items = [h for f in r.json().get("features", []) if hazards.keep(f) and (h := hazards.read(f))]
    if not items:
        return 0

    db = SessionLocal()
    try:
        if not db.get(UniversalNode, "EARTH"):
            db.add(UniversalNode(node_id="EARTH", name="Earth", node_type="nested_system", parent_node_id="SOL"))
            db.flush()
        ids = [h["id"] for h in items]
        known = {row[0] for row in db.query(TelemetryEvent.event_id).filter(TelemetryEvent.event_id.in_(ids))}
        seen_events = {row[0].rsplit("-", 1)[0] for row in db.query(TelemetryEvent.event_id)
                       .filter(TelemetryEvent.event_type == "GLOBAL_HAZARD", TelemetryEvent.event_id.like("GDACS-%"))}
        fresh, first_of_event = [], []
        for h in sorted(items, key=lambda h: h["when"]):
            if h["id"] in known:
                continue
            level = hazards.ALERTS.get(h["alert"], 1)
            db.add(TelemetryEvent(
                event_id=h["id"], node_id="EARTH", timestamp=h["when"], event_type="GLOBAL_HAZARD", magnitude=h["value"], unit=h["unit"],
                raw_value=float(level), latitude=h["lat"], longitude=h["lon"],
                sub_definition=(h["name"] + (f" — {h['country']}" if h["country"] and h["country"] not in h["name"] else ""))[:128],
                event_subtype=h["kind"], data_source="GDACS", is_critical=level >= 2))
            fresh.append(h)
            if h["event"] not in seen_events:
                seen_events.add(h["event"])
                first_of_event.append(h)
        db.commit()

        try:  # people with "my spot" on hear about every new storm, flood, volcano or fire near them, not just the red ones
            import home_alerts
            items, seen_events_now = [], set()
            for h in first_of_event + [x for x in fresh if x["alert"] in ("orange", "red")]:
                if h["event"] in seen_events_now or today - h["when"] > PUSH_MAX_AGE:
                    continue
                seen_events_now.add(h["event"])
                items.append({"kind": "hazard", "id": h["event"], "lat": h["lat"], "lon": h["lon"], "title": f"{h['alert'].capitalize()} alert · {h['name']}",
                              "body": f"{cap(hazards.plain(h['kind'], h['alert'], h['value'], h['unit']))}.", "url": f"/?tab=earth&hazard={h['event']}",
                              "tag": f"hazard-{h['event']}", "time_ms": int(h["when"].timestamp() * 1000), "sticky": h["alert"] == "red"})
            home_alerts.notify_items(db, items)
        except Exception as e:  # noqa: BLE001
            log.warning("Home hazard alerts failed: %s", type(e).__name__)

        loud = [h for h in first_of_event if (h["alert"] == "red" or (h["alert"] == "orange" and h["kind"] == "tropical cyclone"))
                and today - h["when"] <= PUSH_MAX_AGE]
        if loud:
            import push
            from models import PushSubscription
            try:
                subs = db.query(PushSubscription).filter(PushSubscription.anomalies.isnot(False)).all()
                for h in sorted(loud, key=lambda h: h["alert"] != "red")[:3]:
                    if subs:
                        push.send_to(db, subs, {"title": f"{h['alert'].capitalize()} alert · {h['name']}",
                                                "body": f"{cap(hazards.plain(h['kind'], h['alert'], h['value'], h['unit']))}.",
                                                "tag": f"hazard-{h['event']}", "url": f"/?tab=earth&hazard={h['event']}", "timestamp": int(h["when"].timestamp() * 1000),
                                                "actions": [{"action": "show", "title": "Show on globe"}], "vibrate": [200, 100, 200],
                                                "requireInteraction": h["alert"] == "red"})
                        subs = db.query(PushSubscription).filter(PushSubscription.anomalies.isnot(False)).all()
            except Exception as e:
                log.warning("Hazard push failed: %s", type(e).__name__)
        if fresh:
            log.info("Logged %d new hazard advisories", len(fresh))
        return len(fresh)
    finally:
        db.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    while True:
        try:
            sync_once()
        except Exception as e:
            log.warning("Hazards sync failed: %s", e)
        time.sleep(INTERVAL_SECONDS)
