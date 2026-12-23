#!/usr/bin/env python3
"""
Chronicle — the sky on a date. Where the Sun, Moon and planets stood among the zodiac constellations on any day from 1700 to
2100 ("which planets were in Sagittarius on 21 December 2012?"), computed here with no network and no ephemeris file.

Method: Paul Schlyter's low-precision orbital elements (accuracy about 1-2 arcminutes for the planets and ~0.3 degree for the Moon),
precessed to J2000 and placed against the IAU constellation boundaries where they cross the ecliptic. A planet that is a few degrees
off the ecliptic can sit in a neighbouring constellation than its longitude alone suggests, and a body within ~0.5 degree of a boundary
may flip: the facts say so. What *happened* on a date is not computed: anything said about it is general knowledge and must be labelled as such.
"""

import math
import re
from datetime import datetime, timedelta, timezone

try:  # exact two-dimensional IAU boundaries; without it the ecliptic-only method below is used
    import ephem as _ephem
    _EPH = {"Sun": _ephem.Sun, "Moon": _ephem.Moon, "Mercury": _ephem.Mercury, "Venus": _ephem.Venus, "Mars": _ephem.Mars, "Jupiter": _ephem.Jupiter,
            "Saturn": _ephem.Saturn, "Uranus": _ephem.Uranus, "Neptune": _ephem.Neptune}
except Exception:  # noqa: BLE001 - optional dependency
    _ephem, _EPH = None, {}

BODIES = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune"]
YEAR_MIN, YEAR_MAX = 1700, 2100

# IAU constellations where the ecliptic crosses them: (name, start longitude on the J2000 ecliptic in degrees), ascending
CONSTELLATIONS = [
    ("Aries", 29.09), ("Taurus", 53.47), ("Gemini", 90.14), ("Cancer", 117.99), ("Leo", 138.18), ("Virgo", 173.85), ("Libra", 217.80),
    ("Scorpius", 241.10), ("Ophiuchus", 247.97), ("Sagittarius", 266.29), ("Capricornus", 299.70), ("Aquarius", 327.49), ("Pisces", 351.57),
]
_ALIASES = {"capricorn": "Capricornus", "scorpio": "Scorpius"}


def _rad(d: float) -> float:
    return math.radians(d)


def _norm360(d: float) -> float:
    return d % 360.0


def day_number(dt: datetime) -> float:
    """Days since 1999-12-31 00:00 UT (Schlyter's epoch)."""
    dt = dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    return (dt - datetime(1999, 12, 31, tzinfo=timezone.utc)).total_seconds() / 86400.0


def _kepler(M_deg: float, e: float) -> float:
    M = _rad(_norm360(M_deg))
    E = M + e * math.sin(M) * (1.0 + e * math.cos(M))
    for _ in range(12):
        dE = (E - e * math.sin(E) - M) / (1.0 - e * math.cos(E))
        E -= dE
        if abs(dE) < 1e-10:
            break
    return E


def _elements(name: str, d: float) -> dict:
    if name == "Sun":
        return dict(N=0.0, i=0.0, w=282.9404 + 4.70935e-5 * d, a=1.0, e=0.016709 - 1.151e-9 * d, M=356.0470 + 0.9856002585 * d)
    if name == "Moon":
        return dict(N=125.1228 - 0.0529538083 * d, i=5.1454, w=318.0634 + 0.1643573223 * d, a=60.2666, e=0.054900, M=115.3654 + 13.0649929509 * d)
    t = {
        "Mercury": (48.3313, 3.24587e-5, 7.0047, 5.00e-8, 29.1241, 1.01444e-5, 0.387098, 0.0, 0.205635, 5.59e-10, 168.6562, 4.0923344368),
        "Venus": (76.6799, 2.46590e-5, 3.3946, 2.75e-8, 54.8910, 1.38374e-5, 0.723330, 0.0, 0.006773, -1.302e-9, 48.0052, 1.6021302244),
        "Mars": (49.5574, 2.11081e-5, 1.8497, -1.78e-8, 286.5016, 2.92961e-5, 1.523688, 0.0, 0.093405, 2.516e-9, 18.6021, 0.5240207766),
        "Jupiter": (100.4542, 2.76854e-5, 1.3030, -1.557e-7, 273.8777, 1.64505e-5, 5.20256, 0.0, 0.048498, 4.469e-9, 19.8950, 0.0830853001),
        "Saturn": (113.6634, 2.38980e-5, 2.4886, -1.081e-7, 339.3939, 2.97661e-5, 9.55475, 0.0, 0.055546, -9.499e-9, 316.9670, 0.0334442282),
        "Uranus": (74.0005, 1.3978e-5, 0.7733, 1.9e-8, 96.6612, 3.0565e-5, 19.18171, -1.55e-8, 0.047318, 7.45e-9, 142.5905, 0.011725806),
        "Neptune": (131.7806, 3.0173e-5, 1.7700, -2.55e-7, 272.8461, -6.027e-6, 30.05826, 3.313e-8, 0.008606, 2.15e-9, 260.2471, 0.005995147),
    }[name]
    return dict(N=t[0] + t[1] * d, i=t[2] + t[3] * d, w=t[4] + t[5] * d, a=t[6] + t[7] * d, e=t[8] + t[9] * d, M=t[10] + t[11] * d)


def _orbit(name: str, d: float) -> tuple[float, float, float, float]:
    """(heliocentric/geocentric ecliptic longitude deg, latitude deg, distance, true anomaly + w) in the ecliptic of date."""
    el = _elements(name, d)
    E = _kepler(el["M"], el["e"])
    xv = el["a"] * (math.cos(E) - el["e"])
    yv = el["a"] * math.sqrt(1.0 - el["e"] ** 2) * math.sin(E)
    v, r = math.atan2(yv, xv), math.hypot(xv, yv)
    N, i, w = _rad(el["N"]), _rad(el["i"]), _rad(el["w"])
    xh = r * (math.cos(N) * math.cos(v + w) - math.sin(N) * math.sin(v + w) * math.cos(i))
    yh = r * (math.sin(N) * math.cos(v + w) + math.cos(N) * math.sin(v + w) * math.cos(i))
    zh = r * math.sin(v + w) * math.sin(i)
    return _norm360(math.degrees(math.atan2(yh, xh))), math.degrees(math.atan2(zh, math.hypot(xh, yh))), r, math.degrees(v + w)


def _sun_xy(d: float) -> tuple[float, float, float]:
    lon, _, r, _ = _orbit("Sun", d)
    return r * math.cos(_rad(lon)), r * math.sin(_rad(lon)), lon


def _moon_longitude(d: float) -> float:
    lon, _, _, _ = _orbit("Moon", d)
    Ms = _rad(_norm360(356.0470 + 0.9856002585 * d))
    Mm = _rad(_norm360(115.3654 + 13.0649929509 * d))
    Lm = _norm360(318.0634 + 0.1643573223 * d + 125.1228 - 0.0529538083 * d + 115.3654 + 13.0649929509 * d)
    Ls = _norm360(282.9404 + 4.70935e-5 * d + 356.0470 + 0.9856002585 * d)
    D = _rad(_norm360(Lm - Ls))
    F = _rad(_norm360(Lm - (125.1228 - 0.0529538083 * d)))
    corr = (-1.274 * math.sin(Mm - 2 * D) + 0.658 * math.sin(2 * D) - 0.186 * math.sin(Ms) - 0.059 * math.sin(2 * Mm - 2 * D)
            - 0.057 * math.sin(Mm - 2 * D + Ms) + 0.053 * math.sin(Mm + 2 * D) + 0.046 * math.sin(2 * D - Ms) + 0.041 * math.sin(Mm - Ms)
            - 0.035 * math.sin(D) - 0.031 * math.sin(Mm + Ms) - 0.015 * math.sin(2 * F - 2 * D) + 0.011 * math.sin(Mm - 4 * D))
    return _norm360(lon + corr)


def longitude_of_date(name: str, d: float) -> float:
    """Geocentric ecliptic longitude (degrees, equinox of date)."""
    if name == "Sun":
        return _sun_xy(d)[2]
    if name == "Moon":
        return _moon_longitude(d)
    lon, lat, r, _ = _orbit(name, d)
    if name in ("Jupiter", "Saturn", "Uranus"):
        Mj, Ms, Mu = (_rad(_norm360(x)) for x in (19.8950 + 0.0830853001 * d, 316.9670 + 0.0334442282 * d, 142.5905 + 0.011725806 * d))
        if name == "Jupiter":
            lon += (-0.332 * math.sin(2 * Mj - 5 * Ms - _rad(67.6)) - 0.056 * math.sin(2 * Mj - 2 * Ms + _rad(21)) + 0.042 * math.sin(3 * Mj - 5 * Ms + _rad(21))
                    - 0.036 * math.sin(Mj - 2 * Ms) + 0.022 * math.cos(Mj - Ms) + 0.023 * math.sin(2 * Mj - 3 * Ms + _rad(52)) - 0.016 * math.sin(Mj - 5 * Ms - _rad(69)))
        elif name == "Saturn":
            lon += (0.812 * math.sin(2 * Mj - 5 * Ms - _rad(67.6)) - 0.229 * math.cos(2 * Mj - 4 * Ms - _rad(2)) + 0.119 * math.sin(Mj - 2 * Ms - _rad(3))
                    + 0.046 * math.sin(2 * Mj - 6 * Ms - _rad(69)) + 0.014 * math.sin(Mj - 3 * Ms + _rad(32)))
            lat += -0.020 * math.cos(2 * Mj - 4 * Ms - _rad(2)) + 0.018 * math.sin(2 * Mj - 6 * Ms - _rad(49))
        else:
            lon += 0.040 * math.sin(Ms - 2 * Mu + _rad(6)) + 0.035 * math.sin(Ms - 3 * Mu + _rad(33)) - 0.015 * math.sin(Mj - Mu + _rad(20))
    xh = r * math.cos(_rad(lon)) * math.cos(_rad(lat))
    yh = r * math.sin(_rad(lon)) * math.cos(_rad(lat))
    xs, ys, _ = _sun_xy(d)
    return _norm360(math.degrees(math.atan2(yh + ys, xh + xs)))


def to_j2000(lon_of_date: float, year: float) -> float:
    """Remove general precession (~50.3 arcseconds a year) so longitudes sit on the J2000 ecliptic the boundaries are quoted on."""
    return _norm360(lon_of_date - 0.013969 * (year - 2000.0))


def constellation_of(lon_j2000: float) -> str:
    lon = _norm360(lon_j2000)
    name = CONSTELLATIONS[-1][0]  # Pisces wraps through 0 degrees
    for n, start in CONSTELLATIONS:
        if lon >= start:
            name = n
    return name


def edge_distance(lon_j2000: float) -> float:
    """Degrees to the nearest constellation boundary on the ecliptic."""
    lon = _norm360(lon_j2000)
    return min(min(abs(lon - s), 360 - abs(lon - s)) for _, s in CONSTELLATIONS)


def position(name: str, when: datetime) -> dict:
    when = when if when.tzinfo else when.replace(tzinfo=timezone.utc)
    d = day_number(when)
    year = when.year + (when.timetuple().tm_yday - 1) / 365.25
    lon = to_j2000(longitude_of_date(name, d), year)
    if _ephem is not None:
        # a planet a few degrees off the ecliptic can be in a neighbouring constellation: ask for its true sky position
        b = _EPH[name]()
        b.compute(when.astimezone(timezone.utc).strftime("%Y/%m/%d %H:%M:%S"), epoch="2000")
        return {"body": name, "lon": lon, "constellation": _ephem.constellation(b)[1], "edge_deg": 99.0}
    return {"body": name, "lon": lon, "constellation": constellation_of(lon), "edge_deg": edge_distance(lon)}


def sky_at(when: datetime) -> list[dict]:
    return [position(b, when) for b in BODIES]


def moon_phase(when: datetime) -> tuple[str, float]:
    """(phase name, percent of the disc lit) from the Moon's elongation from the Sun."""
    d = day_number(when)
    elong = _norm360(longitude_of_date("Moon", d) - longitude_of_date("Sun", d))
    lit = (1 - math.cos(_rad(elong))) / 2 * 100
    for limit, name in ((11.25, "new moon"), (78.75, "waxing crescent"), (101.25, "first quarter"), (168.75, "waxing gibbous"), (191.25, "full moon"),
                        (258.75, "waning gibbous"), (281.25, "last quarter"), (348.75, "waning crescent"), (361, "new moon")):
        if elong < limit:
            return name, lit
    return "new moon", lit


def stay(body: str, when: datetime, const: str, span_days: int = 800) -> tuple[datetime | None, datetime | None]:
    """When `body` entered and (next) leaves `const` around `when` (scanned daily; retrograde loops can make the span wobble)."""
    step = 1 if body in ("Mercury", "Venus", "Sun", "Moon") else 3
    first = last = None
    for k in range(0, span_days, step):
        t = when - timedelta(days=k)
        if position(body, t)["constellation"] != const:
            break
        first = t
    for k in range(0, span_days, step):
        t = when + timedelta(days=k)
        if position(body, t)["constellation"] != const:
            break
        last = t
    return first, last


def alignments(sky: list[dict], within_deg: float = 8.0) -> list[str]:
    """Plain notes: conjunction pairs and constellations crowded with several bodies."""
    notes = []
    planets = [b for b in sky if b["body"] != "Moon"]
    for i, a in enumerate(planets):
        for b in planets[i + 1:]:
            sep = abs(a["lon"] - b["lon"])
            sep = min(sep, 360 - sep)
            if sep <= within_deg and "Sun" not in (a["body"], b["body"]):
                notes.append(f"{a['body']} and {b['body']} are within {sep:.1f}° of each other along the ecliptic (a close pairing)")
    by_const: dict[str, list[str]] = {}
    for b in sky:
        by_const.setdefault(b["constellation"], []).append(b["body"])
    for c, names in by_const.items():
        if len([n for n in names if n not in ("Sun", "Moon")]) >= 3:
            notes.append(f"{len(names)} bodies share {c}: {', '.join(names)}")
    return notes


# ─── reading a date out of a message ────────────────────────────────────────

_MONTHS = {m: i + 1 for i, m in enumerate("january february march april may june july august september october november december".split())}
_MON = "|".join(sorted(_MONTHS, key=len, reverse=True)) + "|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec"
_DMY = re.compile(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+)?({_MON})\.?,?\s+(\d{{4}})\b", re.I)
_MDY = re.compile(rf"\b({_MON})\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?,?\s+(\d{{4}})\b", re.I)
_ISO = re.compile(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b")
_TODAY = re.compile(r"\b(today|tonight|right now|this (?:evening|morning)|tomorrow|yesterday)\b", re.I)
_STRONG = re.compile(r"\b(planets?|alignments?|aligned|conjunctions?|constellations?|zodiac|retrograde|moon phase|full moon|new moon|eclipse|solstice|equinox|"
                     r"sky (?:look|looked|was|on|at|over)|night sky|stars? (?:look|looked|were|on)|where (?:was|were|is|are) (?:the )?(?:sun|moon|mars|venus|jupiter|saturn|mercury))\b", re.I)
_CONST = re.compile(r"\b(aries|taurus|gemini|cancer|leo|virgo|libra|scorpius|scorpio|ophiuchus|sagittarius|capricornus|capricorn|aquarius|pisces)\b", re.I)


def _month(s: str) -> int:
    s = s.lower()
    return _MONTHS.get(s) or next(v for k, v in _MONTHS.items() if k.startswith(s[:3]))


def parse_date(text: str, now: datetime | None = None) -> datetime | None:
    """A calendar date in the text (12:00 UT), or today/tomorrow/yesterday; None when there is none."""
    now = now or datetime.now(timezone.utc)
    try:
        if (m := _ISO.search(text)):
            return datetime(int(m[1]), int(m[2]), int(m[3]), 12, tzinfo=timezone.utc)
        if (m := _DMY.search(text)):
            return datetime(int(m[3]), _month(m[2]), int(m[1]), 12, tzinfo=timezone.utc)
        if (m := _MDY.search(text)):
            return datetime(int(m[3]), _month(m[1]), int(m[2]), 12, tzinfo=timezone.utc)
    except ValueError:
        return None
    if (m := _TODAY.search(text)):
        w = m.group(1).lower()
        base = now.replace(hour=12, minute=0, second=0, microsecond=0)
        return base + timedelta(days=1 if w == "tomorrow" else -1 if w == "yesterday" else 0)
    return None


def detect(text: str, now: datetime | None = None) -> datetime | None:
    """The date to compute when a message asks about the sky/planets/constellations on a day, else None."""
    if not text or len(text) > 300:
        return None
    when = parse_date(text, now)
    if when is None:
        return None
    if _STRONG.search(text) or _CONST.search(text):
        return when
    return None


def facts(when: datetime) -> list[str]:
    """Computed lines about the sky on `when`, with honest caveats. Never includes what happened on the day."""
    day = when.strftime("%-d %B %Y")
    if not (YEAR_MIN <= when.year <= YEAR_MAX):
        return [f"SKY ON {day}: my calculator is only reliable between {YEAR_MIN} and {YEAR_MAX}, so I cannot place the planets on that date."]
    sky = sky_at(when)
    lines = [f"SKY ON {day} (noon UT; positions along the ecliptic, accurate to about a degree; the Sun's constellation is not the 'zodiac sign' of astrology)."]
    for b in sky:
        near = f" (within {b['edge_deg']:.1f}° of the boundary, so it could sit in the neighbouring constellation)" if b["edge_deg"] < 0.6 else ""
        lines.append(f"- {b['body']}: in {b['constellation']}, ecliptic longitude {b['lon']:.1f}°{near}")
    phase, lit = moon_phase(when)
    lines.append(f"MOON PHASE: {phase}, about {lit:.0f}% of the disc lit.")
    lines.extend(f"NOTE: {n}" for n in alignments(sky))
    return lines


def focus_stays(when: datetime, constellation: str | None) -> list[str]:
    """For a named constellation: which bodies are in it that day and for how long they stay (computed)."""
    if not constellation:
        return []
    c = _ALIASES.get(constellation.lower(), constellation.capitalize())
    out = []
    for b in sky_at(when):
        if b["constellation"] == c and b["body"] != "Moon":
            first, last = stay(b["body"], when, c)
            if first and last:
                out.append(f"{b['body']} was in {c} from about {first:%-d %b %Y} to {last:%-d %b %Y}.")
    return out


def named_constellation(text: str) -> str | None:
    m = _CONST.search(text or "")
    return _ALIASES.get(m.group(1).lower(), m.group(1).capitalize()) if m else None
