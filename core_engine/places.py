#!/usr/bin/env python3
"""
Chronicle — places. A built-in gazetteer (countries, capitals, big cities in `data/places.txt`) so the app can answer
"show me Qatar today" without an external geocoder (Render's shared IP gets throttled by those). `detect` decides whether a
message is a live question about a place; `facts` gathers what the observatory knows there right now: weather, earthquakes
and anomalies nearby, world hazards, the next satellite pass. Nothing about the asker is stored.
"""

import math
import os
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from textutil import cap

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "places.txt")


@dataclass(frozen=True)
class Place:
    name: str          # display name, e.g. "Qatar"
    kind: str          # "country" | "city"
    capital: str       # the place weather is read at (the city itself for a city)
    lat: float         # weather point (capital)
    lon: float
    clat: float        # centre used for "what is happening there"
    clon: float
    radius_km: float
    aliases: tuple[str, ...]


def _norm(text: str) -> str:
    t = text.lower().replace("’", "").replace("'", "")
    t = re.sub(r"[^a-z0-9 ]+", " ", t.replace("-", " "))
    return re.sub(r"\s+", " ", t).strip()


_DISPLAY = {"cote d'ivoire": "Côte d'Ivoire", "dr congo": "DR Congo", "sao tome and principe": "São Tomé and Príncipe", "dprk": "North Korea"}


def _title(name: str) -> str:
    if name in _DISPLAY:
        return _DISPLAY[name]
    return " ".join(w if i and w in ("and", "of", "the") else "-".join(x.capitalize() for x in w.split("-")) for i, w in enumerate(name.split()))


def _load() -> list[Place]:
    out: list[Place] = []
    with open(DATA, encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            p = line.split("|")
            kind, name, aliases, cap, lat, lon, rad = p[0], p[1], p[2], p[3], float(p[4]), float(p[5]), float(p[6])
            clat, clon = (float(p[7]), float(p[8])) if len(p) >= 9 else (lat, lon)
            names = tuple(dict.fromkeys(_norm(x) for x in [name, *[a for a in aliases.split(";") if a]] if _norm(x)))
            out.append(Place(_title(name) if kind == "country" else cap, kind, cap, lat, lon, clat, clon, rad, names))
    return out


PLACES: list[Place] = _load()
_INDEX: dict[str, Place] = {}
for _p in PLACES:
    for _a in _p.aliases:
        _INDEX.setdefault(_a, _p)  # first row wins when two places share a name (countries come before cities)
# the capital's own name also finds the country it governs ("Doha" -> Qatar's weather point is Doha), unless a city row claims it
for _p in PLACES:
    if _p.kind == "country":
        _INDEX.setdefault(_norm(_p.capital), _p)
_MAX_WORDS = max(len(a.split()) for a in _INDEX)


def lookup(text: str) -> Place | None:
    """The place named exactly by `text` ("Qatar", "the UK", "Doha"), else None."""
    return _INDEX.get(_norm(text).removeprefix("the "))


def find_in(text: str) -> tuple[Place, str] | None:
    """The longest place name inside `text`, with the text left over once it is removed."""
    words = _norm(text).split()
    for n in range(min(_MAX_WORDS, len(words)), 0, -1):
        for i in range(0, len(words) - n + 1):
            p = _INDEX.get(" ".join(words[i:i + n]))
            if p:
                return p, " ".join(words[:i] + words[i + n:])
    return None


# What may remain around the place name for the message to count as a live "what is it like there" question.
_TIME = r"(?:today|now|right now|tonight|currently|at the moment|this (?:morning|afternoon|evening|week)|latest|live)"
_ASK = re.compile(
    rf"^(?:please |can you |could you |kronos )?(?:"
    rf"show(?: me)?|take me|fly(?: me)?|go|bring up|zoom(?: in)?|look|point|find|locate|where is|wheres|"
    rf"whats (?:happening|going on|up|new)|what is (?:happening|going on|up)|hows|how is|what about|weather|quakes?|earthquakes?|"
    rf"any (?:quakes|earthquakes|storms|activity)|status|situation|latest|update|conditions|sky)?"
    rf"(?: (?:in|at|over|for|on|of|from|to|near|around|above))?(?: the)?(?: ?{_TIME})*$")


def detect(command: str) -> Place | None:
    """The place a message asks about *right now*, e.g. "show me Qatar today", "what's happening in Japan", "weather in Doha", "Lagos".
    A general question that merely mentions a place ("who ruled France in 1789?") returns None and goes to open conversation."""
    if not command or len(command) > 120:
        return None
    hit = find_in(command)
    if not hit:
        return None
    place, rest = hit
    return place if _ASK.match(rest) else None


def nearest(lat: float, lon: float) -> tuple["Place", float]:
    """The closest gazetteer place (by its weather point) and the distance in km, for naming a spot on the map."""
    best = min(PLACES, key=lambda p: km_between(lat, lon, p.lat, p.lon))
    return best, km_between(lat, lon, best.lat, best.lon)


# ─── facts ──────────────────────────────────────────────────────────────────

def km_between(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(a))


def facts(db, place: Place, now: datetime | None = None) -> list[str]:
    """Plain lines about what the observatory knows at/around `place` right now. Deterministic; every line is measured data."""
    import hazards
    import seismic
    import weather
    from models import TelemetryEvent

    now = now or datetime.now(timezone.utc)
    where = place.name if place.kind == "city" else f"{place.name} (around {place.capital})"
    lines = [f"PLACE: {where}, {place.lat:.2f}, {place.lon:.2f}; looking {place.radius_km:.0f} km around {place.clat:.1f}, {place.clon:.1f}."]

    # weather at the capital / city (never stored; falls back across providers)
    try:
        w = weather.fetch_point(place.lat, place.lon)
    except Exception:  # noqa: BLE001 - a weather outage must not break the answer
        w = None
    lines.append(f"WEATHER in {place.capital} now: {w['plain']} ({'day' if w.get('day') else 'night'} there)." if w
                 else f"WEATHER in {place.capital}: the weather service is not answering right now.")

    since = now - timedelta(hours=24)
    dlat = place.radius_km / 111.0
    box = db.query(TelemetryEvent).filter(
        TelemetryEvent.event_type == "SEISMIC_EVENT", TelemetryEvent.timestamp >= since,
        TelemetryEvent.latitude.between(place.clat - dlat, place.clat + dlat))
    near = []
    for e in box.all():
        if e.latitude is None or e.longitude is None:
            continue
        d = km_between(place.clat, place.clon, e.latitude, e.longitude)
        if d <= place.radius_km:
            near.append((d, e))
    if near:
        top = max(near, key=lambda x: x[1].magnitude or 0)[1]
        anomalies = [e for _, e in near if seismic.is_anomaly(e.event_subtype)]
        lines.append(f"EARTHQUAKES in the last 24 h within {place.radius_km:.0f} km: {len(near)}; strongest M{(top.magnitude or 0):.1f} — {top.sub_definition}"
                     f"{f' ({top.depth_km:.0f} km deep)' if top.depth_km is not None else ''}. {cap(seismic.plain(top.event_subtype, top.magnitude, top.depth_km))}.")
        if anomalies:
            lines.append("ANOMALIES there: " + "; ".join(seismic.describe(e.event_subtype, e.magnitude, e.sub_definition, e.depth_km) for e in anomalies[:2]))
    else:
        lines.append(f"EARTHQUAKES within {place.radius_km:.0f} km in the last 24 h: none recorded by USGS/EMSC.")

    reach = max(place.radius_km * 1.5, 600.0)
    seen: dict[str, tuple[float, TelemetryEvent]] = {}
    for e in (db.query(TelemetryEvent).filter(TelemetryEvent.event_type == "GLOBAL_HAZARD", TelemetryEvent.timestamp >= now - timedelta(hours=72)).all()):
        if e.latitude is None or e.longitude is None:
            continue
        d = km_between(place.clat, place.clon, e.latitude, e.longitude)
        key = e.event_id.rsplit("-", 1)[0]
        if d <= reach and (key not in seen or e.timestamp > seen[key][1].timestamp):
            seen[key] = (d, e)
    if seen:
        for d, e in sorted(seen.values(), key=lambda x: x[0])[:3]:
            alert = {1: "green", 2: "orange", 3: "red"}.get(int(e.raw_value or 1), "green")
            lines.append(f"WORLD HAZARD {d:.0f} km away: {e.sub_definition} ({e.event_subtype}, {alert} alert). "
                         f"{cap(hazards.plain(e.event_subtype, alert, e.magnitude, e.unit))}.")
    else:
        lines.append(f"WORLD HAZARDS (storms, floods, volcanoes, fires) within {reach:.0f} km: none reported by GDACS.")

    try:
        import sdr
        ps = sdr.passes_for_place(round(place.lat, 2), round(place.lon, 2), 24)["passes"]
        if ps:
            p = ps[0]
            lines.append(f"NEXT SATELLITE PASS over {place.capital}: {p['node_id']} at {p['aos'][11:16]} UTC, up to {p['max_el_deg']:.0f}° above the horizon.")
    except Exception:  # noqa: BLE001
        pass
    return lines
