"""
CHRONICLE — the open, read-only science API: the sky, Earth, weather, satellites and how to check them.

Every route here only reads. The full engine (main.py) and the public edition (chronicle_main.py) both mount this router, so a visitor and the
owner see the same numbers from the same code.
"""
import asyncio
import hashlib
import logging
import os
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.encoders import jsonable_encoder
from fastapi.responses import Response
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

import astro
import baseline
import catalogue
import chronicle
import dbsleep
import firms
import guide
import hazards
import heathistory
import orbital
import sdr
import seismic
import weather
from database import SessionLocal, get_db
from models import EpochCheckpoint, SdrPass, SkyAlert, TelemetryEvent, UniversalNode
from service import require_api_key
from workers import sky_scanner, telemetry_sync

log = logging.getLogger("chronos")
router = APIRouter()

# An edition that names groups of events (a swarm, a storm) sets this: session -> {event id: name record}. Unset = no names.
event_names: Callable[[Session], dict] = lambda db: {}

@router.get("/api/nodes")
def get_nodes(node_type: str | None = None, epoch: str | None = None,
                    db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Fetch nodes from the Universal Registry."""
    return {"nodes": _with_live_iss(_nodes(node_type=node_type, epoch=epoch, db=db))}


@dbsleep.cached_read
def _nodes(node_type: str | None, epoch: str | None, db: Session) -> list:
    query = db.query(UniversalNode)
    if node_type:
        query = query.filter(UniversalNode.node_type == node_type)
    if epoch:
        query = query.filter(UniversalNode.epoch == epoch)
    return jsonable_encoder(query.all())


@router.get("/api/nodes/stellar")
@dbsleep.cached_read
def get_stellar_nodes(db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Fetch all stellar nodes for the deep space 3D view."""
    return {"nodes": db.query(UniversalNode).filter(UniversalNode.node_type == "hardware_node").all()}


ORBITAL_TYPES = ["signal_emitting_kinetic_node", "orphaned_kinetic_node", "peripheral_device", "KINETIC_ORBITAL"]


@router.get("/api/nodes/orbital")
def get_orbital_nodes(db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Fetch all orbital/kinetic nodes: satellites, stations, and moons."""
    return {"nodes": _with_live_iss(_orbital_nodes(db=db))}


@dbsleep.cached_read
def _orbital_nodes(db: Session) -> list:
    return jsonable_encoder(db.query(UniversalNode).filter(UniversalNode.node_type.in_(ORBITAL_TYPES)).all())


@router.get("/api/checkpoints")
@dbsleep.cached_read
def get_checkpoints(epoch: str | None = None, db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Fetch ancient epoch checkpoints."""
    query = db.query(EpochCheckpoint)
    if epoch:
        query = query.filter(EpochCheckpoint.epoch == epoch)
    return {"checkpoints": query.all()}


def _with_live_iss(nodes: list) -> list:
    """The ISS position is stored once per window on a sleeping database, so the newest one is laid over the stored row."""
    live = telemetry_sync.latest() if dbsleep.enabled() else None
    if live:
        for n in nodes:
            if n["node_id"] == "ISS":
                n.update(latitude=live["latitude"], longitude=live["longitude"], altitude_km=live["altitude"] or n["altitude_km"])
    return nodes


def _as_utc(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).isoformat()


@router.get("/api/telemetry/stats")
def get_telemetry_stats(db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Aggregated live telemetry — every number here comes from ingested data."""
    out = _stats(db=db)
    live = telemetry_sync.latest() if dbsleep.enabled() else None
    if live:
        out.update(iss_altitude_km=live["altitude"] or out["iss_altitude_km"], iss_velocity_kmh=live["velocity"], iss_last_sync=_as_utc(live["at"]))
    return out


@dbsleep.cached_read
def _stats(db: Session) -> dict:
    since = datetime.now(timezone.utc) - timedelta(hours=24)
    seismic = db.query(TelemetryEvent).filter(TelemetryEvent.event_type == "SEISMIC_EVENT")
    seismic_24h, max_mag_24h = (
        seismic.filter(TelemetryEvent.timestamp >= since)
        .with_entities(func.count(TelemetryEvent.event_id), func.max(TelemetryEvent.magnitude))
        .one()
    )
    iss = db.get(UniversalNode, "ISS")
    last_ping = (db.query(TelemetryEvent).filter(TelemetryEvent.event_type == "TELEMETRY_PING")
                 .order_by(TelemetryEvent.timestamp.desc()).first())
    return {
        "seismic_count": seismic.count(),
        "seismic_24h": seismic_24h,
        "max_mag_24h": max_mag_24h,
        "active_nodes": db.query(UniversalNode).count(),
        "orbital_nodes": db.query(UniversalNode).filter(UniversalNode.node_type.in_(ORBITAL_TYPES)).count(),
        "iss_altitude_km": iss.altitude_km if iss else None,
        "iss_velocity_kmh": last_ping.magnitude if last_ping else None,
        "iss_last_sync": _as_utc(last_ping.timestamp) if last_ping else None,
    }


@router.get("/api/telemetry/seismic")
@dbsleep.cached_read
def get_recent_seismic(limit: int = 10, min_mag: float = 0.0, anomalies: bool = False,
                             db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Most recent seismic events, newest first (up to 300: the globe plots them). `anomalies=true` returns only
    events USGS says are not natural earthquakes (explosions, blasts, collapses…), whatever their magnitude."""
    limit = max(1, min(limit, 300))
    q = db.query(TelemetryEvent).filter(TelemetryEvent.event_type == "SEISMIC_EVENT")
    if anomalies:
        q = q.filter(TelemetryEvent.event_subtype.isnot(None), TelemetryEvent.event_subtype != "earthquake")
    else:
        # magnitude-less rows only pass when no floor was asked for
        q = q.filter(or_(TelemetryEvent.magnitude >= min_mag, TelemetryEvent.magnitude.is_(None))) if min_mag <= 0 \
            else q.filter(TelemetryEvent.magnitude >= min_mag)
    rows = q.order_by(TelemetryEvent.timestamp.desc()).limit(limit).all()
    named = event_names(db)  # events that belong to a coined Lexicon term carry it
    return {"events": [{
        "id": e.event_id, "time": _as_utc(e.timestamp), "magnitude": e.magnitude, "place": e.sub_definition,
        "latitude": e.latitude, "longitude": e.longitude, "depth_km": e.depth_km,
        "kind": seismic.kind_of(e.event_subtype), "anomaly": seismic.is_anomaly(e.event_subtype),
        "standard_name": seismic.standard_name(e.event_subtype), "classification": seismic.classify(e.event_subtype),
        "plain": seismic.plain(e.event_subtype, e.magnitude, e.depth_km),
        "lexicon": named.get(e.event_id),
    } for e in rows]}


@router.get("/api/telemetry/events")
@dbsleep.cached_read
def get_events(event_type: str | None = None, node_id: str | None = None, limit: int = 100,
                     before: datetime | None = None,
                     db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Unfiltered telemetry rows, newest first. Page with `before=<time of last row>`."""
    limit = max(1, min(limit, 500))
    q = db.query(TelemetryEvent)
    if event_type:
        q = q.filter(TelemetryEvent.event_type == event_type)
    if node_id:
        q = q.filter(TelemetryEvent.node_id == node_id)
    if before:
        q = q.filter(TelemetryEvent.timestamp < before)
    rows = q.order_by(TelemetryEvent.timestamp.desc(), TelemetryEvent.event_id).limit(limit).all()
    types = [t for (t,) in db.query(TelemetryEvent.event_type).distinct().order_by(TelemetryEvent.event_type)]
    return {
        "event_types": types,
        "events": [{
            "id": e.event_id, "time": _as_utc(e.timestamp), "type": e.event_type, "node_id": e.node_id,
            "sub_definition": e.sub_definition, "magnitude": e.magnitude, "raw_value": e.raw_value, "unit": e.unit,
            "latitude": e.latitude, "longitude": e.longitude, "depth_km": e.depth_km,
            "source": e.data_source, "critical": bool(e.is_critical), "sealed_in": e.chronicle_height,
        } for e in rows],
        "next_before": _as_utc(rows[-1].timestamp) if len(rows) == limit else None,
    }


_EXPORT_COLS = ("id", "time", "type", "node_id", "sub_definition", "magnitude", "raw_value", "unit", "latitude", "longitude",
                "depth_km", "source", "kind", "critical", "sealed_in")


_TEXT_COLS = {"id", "type", "node_id", "sub_definition", "unit", "source", "kind"}


def _csv_cell(col: str, value, text_cols: set[str] = _TEXT_COLS) -> str:
    """CSV cell. Free-text columns are neutralised against spreadsheet formula injection (=, +, -, @ at the start)."""
    s = "" if value is None else str(value)
    if col in text_cols and s[:1] in ("=", "+", "-", "@", "\t", "\r"):
        s = "'" + s
    return '"' + s.replace('"', '""') + '"' if any(c in s for c in ',"\n\r') else s


@router.get("/api/telemetry/export")
def export_events(format: str = "csv", event_type: str | None = None, hours: int = 24, limit: int = 5000,
                        db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Download raw telemetry as a CSV or JSON file: the last `hours` (≤ 720), newest first, ≤ 20,000 rows.
    `X-Content-SHA256` is the digest of the body so a copy can be checked against what the server sent."""
    import json as _json
    if format not in ("csv", "json"):
        raise HTTPException(400, "format must be csv or json.")
    hours, limit = max(1, min(hours, 720)), max(1, min(limit, 20000))
    since = datetime.now(timezone.utc) - timedelta(hours=hours)
    q = db.query(TelemetryEvent).filter(TelemetryEvent.timestamp >= since)
    if event_type:
        q = q.filter(TelemetryEvent.event_type == event_type)
    rows = q.order_by(TelemetryEvent.timestamp.desc(), TelemetryEvent.event_id).limit(limit).all()
    events = [{
        "id": e.event_id, "time": _as_utc(e.timestamp), "type": e.event_type, "node_id": e.node_id,
        "sub_definition": e.sub_definition, "magnitude": e.magnitude, "raw_value": e.raw_value, "unit": e.unit,
        "latitude": e.latitude, "longitude": e.longitude, "depth_km": e.depth_km, "source": e.data_source,
        "kind": e.event_subtype, "critical": bool(e.is_critical), "sealed_in": e.chronicle_height,
    } for e in rows]
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    if format == "json":
        body = _json.dumps({"generated_at": _as_utc(datetime.now(timezone.utc)), "hours": hours, "count": len(events),
                            "event_type": event_type, "events": events}, indent=1)
        media = "application/json"
    else:
        body = "\n".join([",".join(_EXPORT_COLS)] + [",".join(_csv_cell(c, ev[c]) for c in _EXPORT_COLS) for ev in events]) + "\n"
        media = "text/csv; charset=utf-8"
    return Response(body, media_type=media, headers={
        "Content-Disposition": f'attachment; filename="chronos-telemetry-{stamp}.{format}"',
        "X-Content-SHA256": hashlib.sha256(body.encode()).hexdigest(),
        "Access-Control-Expose-Headers": "X-Content-SHA256, Content-Disposition",
    })


OPEN_DATA = {  # what anyone may download: kind -> (event type, where it comes from)
    "quakes": ("SEISMIC_EVENT", "USGS Earthquake Hazards Program; EMSC (see each row's source)"),
    "hazards": ("GLOBAL_HAZARD", "GDACS, the Global Disaster Alert and Coordination System"),
    "heat": ("THERMAL_ANOMALY", "NASA FIRMS (new heat sources only; heat alone does not show a cause)"),
    "geomagnetic": ("GEOMAGNETIC_KP", "NOAA Space Weather Prediction Center"),
    "flares": ("SOLAR_FLARE", "NOAA GOES X-ray flares"),
}
_OPEN_COLS = ("id", "time", "type", "name", "magnitude", "raw_value", "unit", "latitude", "longitude", "depth_km", "source")
_OPEN_TEXT = {"id", "type", "name", "unit", "source"}


@router.get("/api/open-data")
def open_data(kind: str = "quakes", days: int = 7, format: str = "csv", db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Download recorded events as CSV or JSON: newest first, up to 30 days and 5,000 rows, with the source of every row."""
    if kind not in OPEN_DATA:
        raise HTTPException(422, f"kind must be one of: {', '.join(OPEN_DATA)}.")
    if format not in ("csv", "json"):
        raise HTTPException(422, "format must be csv or json.")
    data = _open_events(kind=kind, days=max(1, min(days, 30)), db=db)
    if format == "json":
        return data
    rows = [",".join(_OPEN_COLS)] + [",".join(_csv_cell(c, e[c], _OPEN_TEXT) for c in _OPEN_COLS) for e in data["events"]]
    return Response("\n".join(rows) + "\n", media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="chronicle-{kind}-{data["days"]}d.csv"'})


@dbsleep.cached_read
def _open_events(kind: str, days: int, db: Session) -> dict:
    event_type, source = OPEN_DATA[kind]
    now = datetime.now(timezone.utc)
    rows = (db.query(TelemetryEvent).filter(TelemetryEvent.event_type == event_type, TelemetryEvent.timestamp >= now - timedelta(days=days))
            .order_by(TelemetryEvent.timestamp.desc(), TelemetryEvent.event_id).limit(5000).all())
    return {"kind": kind, "days": days, "source": source, "generated_at": now.isoformat(), "count": len(rows), "complete": len(rows) < 5000, "events": [{
        "id": e.event_id, "time": _as_utc(e.timestamp), "type": seismic.standard_name(e.event_subtype) if kind == "quakes" else e.event_subtype or kind,
        "name": e.sub_definition, "magnitude": e.magnitude, "raw_value": e.raw_value, "unit": e.unit or ("M" if kind == "quakes" else None),
        "latitude": e.latitude, "longitude": e.longitude, "depth_km": e.depth_km, "source": e.data_source,
    } for e in rows]}


@router.get("/api/weather")
async def get_weather(_: str = Depends(require_api_key)):
    """Current surface weather at ~40 stations on every continent (Open-Meteo, refreshed every 30 min), with any extremes flagged."""
    return weather.snapshot()


@router.get("/api/weather/point")
async def get_weather_point(lat: float, lon: float, _: str = Depends(require_api_key)):
    """Current weather at one place, e.g. a visitor's "home". The coordinates are used for this lookup only: rounded to ~1 km, never stored."""
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise HTTPException(400, "lat must be within ±90 and lon within ±180.")
    try:
        got = await asyncio.to_thread(weather.fetch_point, lat, lon)
    except httpx.HTTPError:
        raise HTTPException(502, "The weather service is not answering right now.")
    if got is None:
        raise HTTPException(502, "No weather data for that place.")
    return got


@router.get("/api/sdr/passes/home")
async def get_home_passes(lat: float, lon: float, hours: int = 24, _: str = Depends(require_api_key)):
    """Upcoming ISS / NOAA passes over any place (e.g. a visitor's home): computed on the fly from the same elements as the
    ground-station predictor. Coordinates are rounded to ~1 km, used for this calculation only and never stored."""
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise HTTPException(400, "lat must be within ±90 and lon within ±180.")
    return await asyncio.to_thread(sdr.passes_for_place, round(lat, 2), round(lon, 2), max(6, min(hours, 48)))


@router.get("/api/knowledge")
def get_knowledge(_: str = Depends(require_api_key)):
    """What is actually held here: every dataset with its count, source and limits, and what is NOT held. Counts come from the files."""
    return catalogue.ledger()


@router.get("/api/ask")
@dbsleep.cached_read
def ask_kronos(q: str = Query(max_length=guide.MAX_CHARS), db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Kronos, open edition: answers from the data held and calculated here. No language model; the question is not stored."""
    return guide.ask(db, q)


@router.get("/api/thermal")
@dbsleep.cached_read
def get_thermal(hours: int = 72, db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """New heat sources seen from space (NASA FIRMS) in the last `hours`: places that lit up where nothing had been detected for four days.
    Heat alone cannot tell a blast or strike from a fire or a new flare, and these are never counted as earthquakes."""
    since = datetime.now(timezone.utc) - timedelta(hours=max(6, min(hours, 240)))
    rows = (db.query(TelemetryEvent).filter(TelemetryEvent.event_type == "THERMAL_ANOMALY", TelemetryEvent.timestamp >= since)
            .order_by(TelemetryEvent.timestamp.desc()).limit(200).all())
    try:  # what each one has turned out to be, from how it behaved afterwards (None until its history exists)
        verdict = heathistory.verdicts(db, [{"id": e.event_id, "latitude": e.latitude, "longitude": e.longitude} for e in rows
                                            if e.latitude is not None and e.longitude is not None])
    except Exception as ex:  # a derived label must never take the list down
        log.warning("Heat verdicts unavailable: %s", type(ex).__name__)
        verdict = {}
    return {"configured": bool(os.getenv("FIRMS_MAP_KEY")), "anomalies": [{
        "id": e.event_id, "latitude": e.latitude, "longitude": e.longitude, "time": _as_utc(e.timestamp), "megawatts": e.magnitude,
        "detections": int(e.raw_value or 1), "strong": bool(e.is_critical), "name": e.sub_definition,
        "plain": firms.plain(e.magnitude or 0.0, 1 if (e.raw_value or 1) <= 1 else 2, bool(e.is_critical)),
        "verdict": verdict.get(e.event_id),
    } for e in rows]}


@router.get("/api/thermal/all")
async def get_thermal_all(regions: str = "", min_mw: float = 0.0, limit: int = 2000, _: str = Depends(require_api_key)):
    """Every new heat source in the chosen regions (comma-separated keys, see the `regions` list in the answer), small ones included.
    Kept in memory from the worker's last worldwide pull (refreshed every 3 h): live only, not archived. Heat alone cannot tell a blast from a fire."""
    keys = [k for k in regions.split(",") if k][:12]
    v = firms.snapshot_view(keys, max(0.0, min_mw), max(1, min(limit, 3000)))
    v["items"] = [{"id": i["id"], "latitude": i["lat"], "longitude": i["lon"], "time": _as_utc(i["last"]), "megawatts": i["mw"], "detections": i["detections"],
                   "strong": i["strong"], "name": i["name"], "plain": firms.plain(i["mw"], 1, i["strong"])} for i in v["items"]]
    return v


@router.get("/api/hazards")
@dbsleep.cached_read
def get_hazards(hours: int = 72, db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Worldwide hazards (GDACS) with a new advisory in the last `hours` (default 72): the latest advisory per event, plus its
    track (positions of earlier advisories, oldest first). Alert levels: green / orange / red."""
    since = datetime.now(timezone.utc) - timedelta(hours=max(6, min(hours, 336)))
    rows = (db.query(TelemetryEvent).filter(TelemetryEvent.event_type == "GLOBAL_HAZARD", TelemetryEvent.timestamp >= since - timedelta(days=10))
            .order_by(TelemetryEvent.timestamp).all())
    by_event: dict[str, list[TelemetryEvent]] = {}
    for e in rows:
        by_event.setdefault(e.event_id.rsplit("-", 1)[0], []).append(e)
    out = []
    for eid, eps in by_event.items():
        last = eps[-1]
        lt = last.timestamp if last.timestamp.tzinfo else last.timestamp.replace(tzinfo=timezone.utc)
        if lt < since:
            continue
        alert = {1: "green", 2: "orange", 3: "red"}.get(int(last.raw_value or 1), "green")
        out.append({
            "id": last.event_id, "event": eid, "kind": last.event_subtype, "name": last.sub_definition, "alert": alert,
            "latitude": last.latitude, "longitude": last.longitude, "value": last.magnitude, "unit": last.unit, "time": _as_utc(last.timestamp),
            "plain": hazards.plain(last.event_subtype, alert, last.magnitude, last.unit),
            "track": [[x.latitude, x.longitude] for x in eps[:-1][-12:] if x.latitude is not None],
        })
    out.sort(key=lambda h: ({"red": 0, "orange": 1, "green": 2}[h["alert"]], h["time"]), reverse=False)
    return {"hazards": out}


@router.get("/api/baseline")
@dbsleep.cached_read
def get_baseline(days: int = 30, db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Today's seismicity against this system's own record (z-scores; see baseline.py)."""
    return baseline.seismic_baseline(db, days=max(7, min(days, 90)))


@router.get("/api/chronicle/verify")
def verify_chronicle(db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Recompute the hash chain over every sealed event."""
    result = _verify_in_thread()  # its own session; this request's connection is only taken for the count below
    result["unsealed"] = (db.query(TelemetryEvent)
                          .filter(TelemetryEvent.chronicle_height.is_(None),
                                  TelemetryEvent.event_type.notin_(chronicle.EPHEMERAL_TYPES)).count())
    return result


def _verify_in_thread() -> dict:
    db = SessionLocal()
    try:
        return chronicle.verify(db)
    finally:
        db.close()


@router.get("/api/anisotropy/sectors")
@dbsleep.cached_read
def get_anisotropy(_: str = Depends(require_api_key)):
    """48 equal-area sky sectors, alert density vs uniform-sky expectation, and which
    sectors deviate significantly (|z| >= 3) — the Sovereign Logic Gate reports the
    measured deviation only; it does not claim a cause."""
    return _anisotropy_in_thread()


def _anisotropy_in_thread() -> dict:
    db = SessionLocal()
    try:
        return sky_scanner.analyze_sectors(db)
    finally:
        db.close()


@router.get("/api/anisotropy/alerts")
@dbsleep.cached_read
def get_sky_alerts(sector: str | None = None, limit: int = 50,
                         db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Raw Gaia transient alerts backing the sector analysis."""
    q = db.query(SkyAlert)
    if sector:
        q = q.filter(SkyAlert.sector == sector)
    rows = q.order_by(SkyAlert.alert_time.desc()).limit(max(1, min(limit, 200))).all()
    return {"alerts": [{
        "name": r.alert_name, "ra": r.ra, "dec": r.dec, "sector": r.sector, "galactic_lat": round(r.galactic_lat, 2),
        "alert_mag": r.alert_mag, "delta_mag": r.delta_mag, "class": r.alert_class, "time": _as_utc(r.alert_time),
    } for r in rows]}


@router.get("/api/orbital/catalog")
async def get_orbital_catalog(_: str = Depends(require_api_key)):
    """~1,500 real objects as public TLEs, classified by shell. Served from cache only (never blocks on CelesTrak);
    `ready: false` while the first refresh is still running. The browser propagates positions itself (SGP4)."""
    return await asyncio.to_thread(orbital.catalog)


@router.get("/api/epoch/pole-track")
async def get_pole_track(start: float = -13000.0, end: float = 3000.0, step: float = 100.0,
                         _: str = Depends(require_api_key)):
    """The celestial pole's path through the J2000 sky (IAU 2006 precession): [{year, ra, dec}]. Lets the UI scrub
    through millennia smoothly from one request instead of one per slider tick."""
    if not (-15000.0 <= start < end <= 20000.0) or step < 10.0 or (end - start) / step > 400:
        raise HTTPException(status_code=422, detail="start/end within -15000..20000, step >= 10, at most 400 points.")
    points, y = [], start
    while y <= end + 1e-9:
        ra, dec = astro.pole_of_date(y)
        points.append({"year": round(y, 2), "ra": round(ra, 4), "dec": round(dec, 4)})
        y += step
    return {"frame": "J2000", "points": points}


@dbsleep.cached_read
def _sky_stars(db: Session) -> list:
    """The tracked stars, held once: scrubbing through the years must not ask the database for them each time."""
    n = UniversalNode
    return [list(r) for r in db.query(n.node_id, n.name, n.ra, n.dec, n.pm_ra_mas_yr, n.pm_dec_mas_yr).filter(n.node_type == "hardware_node", n.ra.isnot(None))]


@router.get("/api/epoch/sky")
def get_epoch_sky(year: float = 2000.0, db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Where the tracked stars — and the celestial pole — actually were/will be in `year`,
    computed from IAU 2006 precession + catalogue proper motion. Powers /find --layer historical."""
    if not (-15000.0 <= year <= 20000.0):
        raise HTTPException(status_code=422, detail="year must be between -15000 and 20000.")
    positioned = []
    for node_id, name, ra, dec, pm_ra, pm_dec in _sky_stars(db=db):
        at = astro.star_at_epoch(ra, dec, pm_ra or 0.0, pm_dec or 0.0, year)
        positioned.append({"node_id": node_id, "name": name, "ra_j2000": ra, "dec_j2000": dec,
                           "ra": round(at["ra"], 4), "dec": round(at["dec"], 4),
                           "pm_shift_arcsec": round(at["pm_shift_arcsec"], 1)})
    pole_ra, pole_dec = astro.pole_of_date(year)
    nearest = min(positioned, key=lambda p: astro.separation_deg(pole_ra, pole_dec, p["ra_j2000"], p["dec_j2000"]),
                 default=None)
    pole_star = None
    if nearest is not None:
        sep = astro.separation_deg(pole_ra, pole_dec, nearest["ra_j2000"], nearest["dec_j2000"])
        pole_star = {"node_id": nearest["node_id"], "name": nearest["name"], "separation_deg": round(sep, 2)}
    return {"year": year, "pole_ra_j2000": round(pole_ra, 4), "pole_dec_j2000": round(pole_dec, 4),
            "pole_star": pole_star, "stars": positioned}


@router.get("/api/sdr/passes")
def get_sdr_passes(node_id: str | None = None, db: Session = Depends(get_db), _: str = Depends(require_api_key)):
    """Predicted contact windows (SGP4 + Doppler) for the tracked beacons, next 48h."""
    out = _passes(node_id=node_id, db=db)
    now = datetime.now(timezone.utc)
    out["passes"] = [p for p in out["passes"] if datetime.fromisoformat(p["los"]) >= now]  # one may have ended since the list was read
    return out


@dbsleep.cached_read
def _passes(node_id: str | None, db: Session) -> dict:
    q = db.query(SdrPass).filter(SdrPass.los >= datetime.now(timezone.utc))
    if node_id:
        q = q.filter(SdrPass.node_id == node_id)
    rows = q.order_by(SdrPass.aos).limit(50).all()
    return {"ground_station": {"lat": sdr.GROUND_LAT, "lon": sdr.GROUND_LON, "alt_m": sdr.GROUND_ALT_M},
            "beacons": {k: {"freq_hz": v[1], "description": v[2]} for k, v in sdr.BEACONS.items()},
            "passes": [{
                "id": r.pass_id, "node_id": r.node_id, "beacon_freq_hz": r.beacon_freq_hz,
                "aos": _as_utc(r.aos), "tca": _as_utc(r.tca), "los": _as_utc(r.los),
                "max_el_deg": r.max_el_deg, "tca_az_deg": r.tca_az_deg, "tca_doppler_hz": round(r.tca_doppler_hz, 1),
                "aos_doppler_hz": round(r.aos_doppler_hz, 1) if r.aos_doppler_hz is not None else None,
            } for r in rows]}
