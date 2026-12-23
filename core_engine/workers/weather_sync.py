#!/usr/bin/env python3
"""
Chronicle — world surface weather (Open-Meteo): one request every 30 minutes for ~40 stations on every continent.
The current picture lives in memory (`weather.snapshot`); only extremes are stored, as `WEATHER_EXTREME` rows, one per
station, kind and day. Extreme-heat/wind/rain/hail rows also push to subscribers who have anomaly alerts on, once.
"""

import logging
import os
import sys
import time
from datetime import datetime, timezone

import httpx

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import weather
from database import SessionLocal
from models import TelemetryEvent, UniversalNode
from textutil import cap

log = logging.getLogger("chronos.worker.weather")

INTERVAL_SECONDS = weather.INTERVAL_S


def sync_once() -> int:
    """Refresh the weather map and record new extremes. Returns the number of new extreme rows. Raises on failure."""
    try:
        r = httpx.get(weather.URL, timeout=30.0, headers={"User-Agent": weather.METNO_UA}, params={
            "latitude": ",".join(str(s[2]) for s in weather.STATIONS), "longitude": ",".join(str(s[3]) for s in weather.STATIONS),
            "current": weather.CURRENT, "wind_speed_unit": "kmh", "timezone": "GMT"})
        r.raise_for_status()
        stations = weather.parse(r.json())
    except httpx.HTTPError as e:  # Open-Meteo throttles Render's shared IP (429): use met.no for this round
        log.warning("Open-Meteo refused (%s) — using MET Norway", type(e).__name__)
        stations = weather.parse(weather.fetch_metno(weather.STATIONS))
    if not stations:
        raise RuntimeError("no weather source returned usable stations")
    try:  # air quality is a bonus: its failure never costs the weather map
        r = httpx.get(weather.AQ_URL, timeout=30.0, headers={"User-Agent": weather.METNO_UA}, params={
            "latitude": ",".join(str(s[2]) for s in weather.STATIONS), "longitude": ",".join(str(s[3]) for s in weather.STATIONS),
            "current": weather.AQ_CURRENT, "timezone": "GMT"})
        r.raise_for_status()
        weather.attach_air(stations, r.json())
    except Exception as e:
        log.warning("Air quality unavailable (%s)", type(e).__name__)
    weather.store(stations)

    now = datetime.now(timezone.utc)
    day = now.strftime("%Y%m%d")
    wanted = [(f"WX-{s['id']}-{e['kind'].replace(' ', '-')}-{day}", s, e) for s in stations for e in s["extremes"]]
    if not wanted:
        return 0
    db = SessionLocal()
    try:
        if not db.get(UniversalNode, "EARTH"):
            db.add(UniversalNode(node_id="EARTH", name="Earth", node_type="nested_system", parent_node_id="SOL"))
            db.flush()
        known = {row[0] for row in db.query(TelemetryEvent.event_id).filter(TelemetryEvent.event_id.in_([w[0] for w in wanted]))}
        fresh = []
        for eid, s, e in wanted:
            if eid in known:
                continue
            db.add(TelemetryEvent(event_id=eid, node_id="EARTH", timestamp=now, event_type="WEATHER_EXTREME", magnitude=e["value"], unit=e["unit"],
                                  latitude=s["lat"], longitude=s["lon"], sub_definition=f"{s['name']}: {e['text']}"[:128],
                                  event_subtype=e["kind"], data_source="Open-Meteo", is_critical=True))
            fresh.append((s, e))
        db.commit()
        if fresh:
            log.info("Logged %d weather extremes", len(fresh))
            import push
            from models import PushSubscription
            try:
                subs = db.query(PushSubscription).filter(PushSubscription.anomalies.isnot(False)).all()
                for s, e in fresh[:3]:
                    if subs:
                        push.send_to(db, subs, {"title": f"{e['kind'].capitalize()} · {s['name']}", "body": f"{cap(s['plain'])} ({e['text']}).",
                                                "tag": f"wx-{s['id']}-{e['kind']}", "url": "/?tab=earth", "actions": [{"action": "show", "title": "Show it"}]})
                        subs = db.query(PushSubscription).filter(PushSubscription.anomalies.isnot(False)).all()
            except Exception as ex:
                log.warning("Weather push failed: %s", type(ex).__name__)
        return len(fresh)
    finally:
        db.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    while True:
        try:
            sync_once()
        except Exception as e:
            log.warning("Weather sync failed: %s", e)
        time.sleep(INTERVAL_SECONDS)
