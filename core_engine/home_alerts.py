#!/usr/bin/env python3
"""
Chronicle — alerts for "my spot". A device that opts in keeps a ROUNDED location (about 5 km), a radius (50 or 100 km) and the kinds of
event it wants; everything recorded within that radius is pushed to it: earthquakes and explosions of any size, new heat sources seen from
space, weather extremes at the spot, and (because they are large) storms, floods and the like within three times the radius.
Turning it off, or unsubscribing, deletes the spot. Nothing here is logged with coordinates.
"""

import logging
import time
from collections import deque

import places
from models import PushSubscription

log = logging.getLogger("chronos.home_alerts")

KINDS = ("quake", "heat", "hazard", "weather")
RADII = (50.0, 100.0)
SPOT_STEP = 0.05          # degrees: ~5 km, so the stored spot is not a street address
HAZARD_REACH = 3.0        # storms and floods are large: their alert radius is this many times the chosen one
MAX_INDIVIDUAL = 3        # more than this many matches at once become one summary
MAX_PER_HOUR = 10         # per device: a swarm of micro-quakes must not bury the phone
SEEN_TTL_S = 48 * 3600

_sent: dict[str, deque] = {}
_seen: dict[str, float] = {}


def round_spot(lat: float, lon: float) -> tuple[float, float]:
    return round(round(lat / SPOT_STEP) * SPOT_STEP, 2), round(round(lon / SPOT_STEP) * SPOT_STEP, 2)


def snap_radius(r: float | None) -> float:
    return min(RADII, key=lambda x: abs(x - (r if r is not None else RADII[-1])))


def settings(sub: PushSubscription) -> dict:
    on = sub.home_lat is not None and sub.home_lon is not None
    return {"enabled": on, "lat": sub.home_lat if on else None, "lon": sub.home_lon if on else None,
            "radius_km": sub.home_radius_km if on else None, "kinds": [k for k in (sub.home_kinds or "").split(",") if k] if on else []}


def configure(sub: PushSubscription, *, enabled: bool | None, lat: float | None, lon: float | None, radius_km: float | None, kinds: list[str] | None) -> dict:
    """Apply a settings change to a subscription (the caller commits). Returns the resulting settings."""
    if enabled is False:
        sub.home_lat = sub.home_lon = sub.home_radius_km = None
        sub.home_kinds = None
        return settings(sub)
    if enabled or (sub.home_lat is not None):
        if lat is not None and lon is not None:
            sub.home_lat, sub.home_lon = round_spot(lat, lon)
        if sub.home_lat is None or sub.home_lon is None:
            raise ValueError("A location is needed to switch this on.")
        if radius_km is not None or sub.home_radius_km is None:
            sub.home_radius_km = snap_radius(radius_km)
        if kinds is not None or not sub.home_kinds:
            chosen = [k for k in (kinds if kinds is not None else KINDS) if k in KINDS]
            if not chosen:  # nothing selected would leave the switch "on" while delivering nothing (and the next change would quietly re-enable everything)
                raise ValueError("Pick at least one kind of alert, or turn my-spot alerts off.")
            sub.home_kinds = ",".join(dict.fromkeys(chosen))
    return settings(sub)


def _subs(db, kind: str) -> list[PushSubscription]:
    rows = db.query(PushSubscription).filter(PushSubscription.home_lat.isnot(None), PushSubscription.home_lon.isnot(None)).all()
    return [s for s in rows if kind in (s.home_kinds or "").split(",")]


def spots(db, kind: str) -> list[tuple[float, float, float]]:
    """(lat, lon, reach_km) of every opted-in spot that wants this kind: lets a worker skip all the work when nobody is listening."""
    return [(s.home_lat, s.home_lon, (s.home_radius_km or RADII[-1]) * (HAZARD_REACH if kind == "hazard" else 1.0)) for s in _subs(db, kind)]


def within_any(lat: float, lon: float, spot_list: list[tuple[float, float, float]]) -> bool:
    return any(places.km_between(lat, lon, a, b) <= r for a, b, r in spot_list)


def _recent(sub_id: str, now: float) -> int:
    q = _sent.setdefault(sub_id, deque())
    while q and now - q[0] > 3600:
        q.popleft()
    return len(q)


def notify_items(db, items: list[dict]) -> dict[str, set[str]]:
    """items: [{kind, id, lat, lon, title, body, url, tag?, time_ms?, vibrate?, sticky?}]. Pushes each to every opted-in device whose spot is within
    reach. Returns item id -> ids of the devices that were sent it (so the general alerts can skip them)."""
    import push
    done: dict[str, set[str]] = {}
    if not items or not push.is_configured():
        return done
    now = time.time()
    for k in [k for k, t in _seen.items() if now - t > SEEN_TTL_S]:
        _seen.pop(k, None)
    for kind in {i["kind"] for i in items}:
        mine = [i for i in items if i["kind"] == kind and i.get("lat") is not None and i.get("lon") is not None]
        for sub in _subs(db, kind):
            sid, reach = sub.subscription_id, (sub.home_radius_km or RADII[-1]) * (HAZARD_REACH if kind == "hazard" else 1.0)
            hits = []
            for i in mine:
                km = places.km_between(sub.home_lat, sub.home_lon, i["lat"], i["lon"])
                if km <= reach and f"{sid}:{kind}:{i['id']}" not in _seen:
                    hits.append((km, i))
            if not hits:
                continue
            hits.sort(key=lambda x: x[0])
            for _, i in hits:
                _seen[f"{sid}:{kind}:{i['id']}"] = now
            room = MAX_PER_HOUR - _recent(sid, now)
            if room <= 0:
                log.info("Home alerts: hourly cap reached for %s…", sid[:8])
                continue
            if len(hits) > MAX_INDIVIDUAL or room < len(hits):
                lines = "; ".join(f"{km:.0f} km: {i['title']}" for km, i in hits[:3])
                payload = {"title": f"{len(hits)} new events near your spot", "body": lines + ("…" if len(hits) > 3 else ""), "tag": f"home-{kind}-summary", "url": "/?tab=earth"}
                batch = [(payload, hits)]
            else:
                batch = [({"title": f"{i['title']} · {km:.0f} km from you", "body": i["body"], "tag": i.get("tag") or f"home-{kind}-{i['id']}", "url": i["url"],
                           **({"timestamp": i["time_ms"]} if i.get("time_ms") else {}), "actions": [{"action": "show", "title": "Show it"}],
                           **({"vibrate": i["vibrate"]} if i.get("vibrate") else {}), **({"requireInteraction": True} if i.get("sticky") else {})}, [(km, i)])
                         for km, i in hits]
            for payload, covered in batch:
                if push.send_to(db, [sub], payload):
                    _sent.setdefault(sid, deque()).append(now)
                    for _, i in covered:
                        done.setdefault(i["id"], set()).add(sid)
    return done


def quake_items(quakes: list[dict]) -> list[dict]:
    import push
    import seismic
    out = []
    for q in quakes:
        if q.get("lat") is None or q.get("lon") is None:
            continue
        anomaly = seismic.is_anomaly(q.get("kind"))
        mag = q.get("mag")
        title = (f"{seismic.standard_name(q.get('kind'))} · M{mag:.1f}" if mag is not None else seismic.standard_name(q.get("kind"))) if anomaly \
            else (f"M{mag:.1f} earthquake" if mag is not None else "Earthquake")
        body = seismic.describe(q.get("kind"), mag, q.get("place"), q.get("depth_km")) if anomaly else (q.get("place") or "Unknown location")
        out.append({"kind": "quake", "id": str(q["id"]), "lat": q["lat"], "lon": q["lon"], "title": title, "body": body, "url": push._quake_link(q),
                    "tag": f"{'anomaly' if anomaly else 'quake'}-{q['id']}", "time_ms": q.get("time_ms"),
                    "vibrate": [200, 100, 200, 100, 400] if anomaly else None, "sticky": anomaly or (mag or 0) >= 6.0})
    return out


def notify_quakes(db, quakes: list[dict]) -> dict[str, set[str]]:
    return notify_items(db, quake_items(quakes))
