"""
CHRONICLE — what a seismic packet *is*, in Chronicle terms.

USGS labels every event with a `type`. Real earthquakes are "earthquake"; a blast that the networks recognised
shows up as "explosion", "nuclear explosion", "quarry blast", ... We never guess: an event is an anomaly only when the
catalogue itself says it is not a natural earthquake. Anomalies are alerted at ANY magnitude.
"""

from textutil import cap

NATURAL = {"earthquake", "", None}

# USGS `type` → (Chronicle sub-definition, human label)
_KINETIC = {"explosion", "nuclear explosion", "chemical explosion", "quarry blast", "mining explosion", "quarry", "blast"}
_STRUCTURAL = {"mine collapse", "collapse", "rock burst", "landslide", "ice quake", "building collapse", "accidental explosion"}
_ATMOSPHERIC = {"sonic boom", "meteor", "meteorite", "atmospheric explosion", "air blast"}

# EMSC `evtype` is two letters: certainty + type. Only letters seen in the live feed and decoded against EMSC's own
# QuakeML (<type>) are mapped; anything else is kept verbatim ("emsc xx") rather than guessed at.
_EMSC_TYPE = {"e": "earthquake", "i": "induced or triggered event", "h": "chemical explosion", "k": "other event"}


def emsc_kind(evtype: str | None) -> str:
    """EMSC two-letter `evtype` ("ke", "sh", ...) → the shared event kind used everywhere else ("earthquake", "chemical explosion", ...)."""
    code = (evtype or "ke").strip().lower()
    if len(code) == 2 and code[1] in _EMSC_TYPE:
        return _EMSC_TYPE[code[1]]
    return f"emsc {code}"


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    from math import asin, cos, radians, sin, sqrt
    p1, p2 = radians(lat1), radians(lat2)
    a = sin((p2 - p1) / 2) ** 2 + cos(p1) * cos(p2) * sin(radians(lon2 - lon1) / 2) ** 2
    return 12742.0 * asin(sqrt(a))


def same_event(t1, lat1, lon1, t2, lat2, lon2, max_dt_s: float = 60.0, max_km: float = 100.0) -> bool:
    """Two catalogues reporting one real event: origin times within a minute and epicentres within 100 km."""
    if None in (lat1, lon1, lat2, lon2):
        return False
    return abs((t1 - t2).total_seconds()) <= max_dt_s and haversine_km(lat1, lon1, lat2, lon2) <= max_km


def kind_of(raw: str | None) -> str:
    """USGS event type, normalised ("earthquake" when absent: all rows ingested before this field existed)."""
    return (raw or "earthquake").strip().lower() or "earthquake"


def is_anomaly(raw: str | None) -> bool:
    return kind_of(raw) != "earthquake"


def classify(raw: str | None) -> str:
    """The Chronicle term for this kind of event. Always shown after the standard name (`title`), never instead of it."""
    k = kind_of(raw)
    if k in _KINETIC or "explosion" in k or "blast" in k:
        return "High-Energy_Kinetic_Pulse"
    if k in _ATMOSPHERIC:
        return "Atmospheric_Gateway_Transition"
    if k in _STRUCTURAL or "collapse" in k:
        return "Structural_Node_Failure"
    if k == "earthquake":
        return "Geometric_Node_Reconfiguration"
    return "Unclassified_Kinetic_Event"


_STANDARD = {"quarry": "Quarry blast", "blast": "Blast", "induced or triggered event": "Induced seismic event", "ice quake": "Icequake",
             "rock burst": "Rockburst", "meteorite": "Meteor"}


def standard_name(raw: str | None) -> str:
    """The name a seismologist would use, from the catalogue's own label."""
    k = kind_of(raw)
    if k.startswith("emsc ") or k == "other event":
        return "Seismic event of unlisted type"
    return _STANDARD.get(k) or cap(k)


def title(raw: str | None) -> str:
    """Standard name first, Chronicle term second: "Quarry blast (High-Energy Kinetic Pulse)"."""
    return f"{standard_name(raw)} ({classify(raw).replace('_', ' ')})"


def describe(raw: str | None, mag: float | None, place: str | None, depth_km: float | None) -> str:
    """One line: standard name, Chronicle term, size, place and an everyday explanation."""
    m = f"M{mag:.1f}" if mag is not None else "M?"
    d = f", {depth_km:.0f} km deep" if depth_km is not None else ""
    return f"{title(raw)} · {m} — {place or 'unknown location'}{d}. {cap(plain(raw, mag, depth_km))}."


# ─── Plain-language glosses (Chronicle terms are never shown without one) ──────────────────────────────

def quake_energy_joules(mag: float) -> float:
    """Radiated seismic energy, Gutenberg–Richter: log10 E = 1.5 M + 4.8 (joules)."""
    return 10 ** (1.5 * mag + 4.8)


def tnt_text(joules: float) -> str:
    kg = joules / 4.184e6
    if kg < 1:
        g = kg * 1000
        return f"{g:,.0f} g of TNT" if g >= 1 else "a fraction of a gram of TNT"
    if kg < 1000:
        return f"{kg:,.0f} kg of TNT"
    t = kg / 1000
    if t < 1000:
        return f"{t:,.0f} tonnes of TNT"
    if t < 1e6:
        return f"{t / 1000:,.1f} kilotons of TNT"
    return f"{t / 1e6:,.1f} megatons of TNT"


def _what(raw: str | None) -> str:
    k = kind_of(raw)
    if k == "earthquake":
        return "a natural earthquake (rock slipping along a fault)"
    if k == "induced or triggered event":
        return "a human-triggered tremor (mining, a reservoir or fluid injection) rather than a fault slipping on its own"
    if "nuclear" in k:
        return "a nuclear explosion as catalogued by the seismic networks"
    if k in ("quarry blast", "quarry", "mining explosion"):
        return "a quarry or mining blast (routine industrial blasting)"
    if "explosion" in k or "blast" in k:
        return "an explosion picked up by seismometers (industrial, mining or military)"
    if "collapse" in k or k in ("rock burst", "landslide", "ice quake"):
        return "ground giving way: a collapse, rock burst or slide"
    if k in ("sonic boom", "air blast", "meteor", "meteorite", "atmospheric explosion"):
        return "a shock wave from the air (sonic boom or meteor)"
    return f"an event the catalogue labels “{k}” rather than an earthquake"


def _scale(mag: float | None) -> str:
    if mag is None:
        return "size not reported"
    if mag < 2:
        return "tiny: too small to feel"
    if mag < 3:
        return "very small: rarely felt"
    if mag < 4:
        return "small: felt only near the source"
    if mag < 5:
        return "light to moderate: widely felt, little damage"
    if mag < 6:
        return "moderate: can damage weak buildings nearby"
    if mag < 7:
        return "strong: damaging near the source"
    return "major: destructive"


def plain(raw: str | None, mag: float | None, depth_km: float | None = None) -> str:
    """One everyday-English sentence: what it is, how big, and how much energy that is."""
    energy = f", about the energy of {tnt_text(quake_energy_joules(mag))}" if mag is not None else ""
    shallow = ", right at the surface" if depth_km is not None and depth_km <= 1 and is_anomaly(raw) else ""
    return f"{_what(raw)}{shallow}, {_scale(mag)}{energy}"
