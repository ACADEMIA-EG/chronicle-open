"""
CHRONICLE — surface weather around the world (Open-Meteo, free, no key).

~40 stations spread over every continent (deliberately including Africa, the Middle East and Asia, where the quake feeds are
thin) are read in ONE request every 30 minutes and kept in memory: current weather is a map layer, not a history, so it
does not grow the database. Only *extremes* (heat, cold, gales, torrential rain, hail storms) are stored, one row per
station/kind/day (`WEATHER_EXTREME`), so they reach the event ledger and the raw event list.
"""
import threading
import time
from datetime import datetime, timezone

# (id, name, lat, lon)
STATIONS: list[tuple[str, str, float, float]] = [
    ("CAIRO", "Cairo", 30.04, 31.24), ("LAGOS", "Lagos", 6.52, 3.38), ("NAIROBI", "Nairobi", -1.29, 36.82),
    ("JOHANNESBURG", "Johannesburg", -26.20, 28.05), ("DAKAR", "Dakar", 14.72, -17.47), ("ADDIS", "Addis Ababa", 9.03, 38.74),
    ("CASABLANCA", "Casablanca", 33.57, -7.59), ("KINSHASA", "Kinshasa", -4.44, 15.27), ("KHARTOUM", "Khartoum", 15.50, 32.56),
    ("DUBAI", "Dubai", 25.20, 55.27), ("RIYADH", "Riyadh", 24.71, 46.68), ("TEHRAN", "Tehran", 35.69, 51.39),
    ("BAGHDAD", "Baghdad", 33.31, 44.36), ("ISTANBUL", "Istanbul", 41.01, 28.98), ("TELAVIV", "Tel Aviv", 32.09, 34.78),
    ("DELHI", "Delhi", 28.61, 77.21), ("MUMBAI", "Mumbai", 19.08, 72.88), ("DHAKA", "Dhaka", 23.81, 90.41),
    ("KARACHI", "Karachi", 24.86, 67.01), ("BANGKOK", "Bangkok", 13.76, 100.50), ("SINGAPORE", "Singapore", 1.35, 103.82),
    ("JAKARTA", "Jakarta", -6.21, 106.85), ("MANILA", "Manila", 14.60, 120.98), ("BEIJING", "Beijing", 39.90, 116.41),
    ("SHANGHAI", "Shanghai", 31.23, 121.47), ("TOKYO", "Tokyo", 35.68, 139.69), ("SEOUL", "Seoul", 37.57, 126.98),
    ("ULAANBAATAR", "Ulaanbaatar", 47.89, 106.91), ("LONDON", "London", 51.51, -0.13), ("PARIS", "Paris", 48.86, 2.35),
    ("MOSCOW", "Moscow", 55.76, 37.62), ("REYKJAVIK", "Reykjavik", 64.15, -21.94), ("NEWYORK", "New York", 40.71, -74.01),
    ("MEXICO", "Mexico City", 19.43, -99.13), ("LOSANGELES", "Los Angeles", 34.05, -118.24), ("ANCHORAGE", "Anchorage", 61.22, -149.90),
    ("SAOPAULO", "São Paulo", -23.55, -46.63), ("BUENOSAIRES", "Buenos Aires", -34.60, -58.38), ("LIMA", "Lima", -12.05, -77.04),
    ("SYDNEY", "Sydney", -33.87, 151.21), ("AUCKLAND", "Auckland", -36.85, 174.76), ("PERTH", "Perth", -31.95, 115.86),
    ("MCMURDO", "McMurdo (Antarctica)", -77.85, 166.67),
]

CURRENT = "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m,is_day"
URL = "https://api.open-meteo.com/v1/forecast"
INTERVAL_S = 30 * 60

# WMO weather interpretation codes (the ones Open-Meteo returns)
WMO = {
    0: "clear sky", 1: "mostly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "freezing fog",
    51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 56: "freezing drizzle", 57: "heavy freezing drizzle",
    61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "heavy freezing rain",
    71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains", 80: "light showers", 81: "showers", 82: "violent showers",
    85: "snow showers", 86: "heavy snow showers", 95: "thunderstorm", 96: "thunderstorm with hail", 99: "severe thunderstorm with hail",
}

_lock = threading.Lock()
_cache: dict = {"at": None, "stations": []}


def describe(code: int | None) -> str:
    return WMO.get(int(code), "unsettled") if code is not None else "unknown"


def compass(deg: float | None) -> str:
    if deg is None:
        return ""
    return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][int((deg % 360) / 45 + 0.5) % 8]


def extremes(s: dict) -> list[dict]:
    """What, if anything, is extreme at this station right now: [{kind, value, unit, text}]."""
    out = []
    t, feels, gust, rain, code = s.get("temp"), s.get("feels"), s.get("gust"), s.get("precip"), s.get("code")
    if t is not None and (t >= 42 or (feels or 0) >= 47):
        out.append({"kind": "extreme heat", "value": max(t, feels or t), "unit": "°C", "text": f"{t:.0f}°C (feels like {feels:.0f}°C)" if feels is not None else f"{t:.0f}°C"})
    if t is not None and t <= -25:
        out.append({"kind": "extreme cold", "value": t, "unit": "°C", "text": f"{t:.0f}°C"})
    if gust is not None and gust >= 80:
        out.append({"kind": "damaging wind", "value": gust, "unit": "km/h", "text": f"gusts of {gust:.0f} km/h"})
    if rain is not None and rain >= 10:
        out.append({"kind": "torrential rain", "value": rain, "unit": "mm", "text": f"{rain:.0f} mm in 15 minutes"})
    if code in (96, 99):
        out.append({"kind": "hail storm", "value": float(code), "unit": "wmo", "text": describe(code)})
    return out


def plain(s: dict) -> str:
    """One everyday sentence about a station's weather."""
    bits = [f"{describe(s.get('code'))}, {s['temp']:.0f}°C" if s.get("temp") is not None else describe(s.get("code"))]
    if s.get("feels") is not None and s.get("temp") is not None and abs(s["feels"] - s["temp"]) >= 3:
        bits.append(f"feels like {s['feels']:.0f}°C")
    if s.get("wind") is not None:
        bits.append(f"wind {s['wind']:.0f} km/h {compass(s.get('dir'))}".strip())
    if s.get("humidity") is not None:
        bits.append(f"humidity {s['humidity']:.0f}%")
    return ", ".join(bits)


# --- air quality (Open-Meteo's air-quality API, same stations, one request, best effort: if it fails the weather map simply has no air line)
AQ_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
AQ_CURRENT = "us_aqi,pm2_5,pm10"
AQI_BANDS = [(50, "good"), (100, "moderate"), (150, "unhealthy for sensitive groups"), (200, "unhealthy"), (300, "very unhealthy")]
AQI_HAZARDOUS = 300


def aqi_band(aqi: float) -> str:
    """US Air Quality Index → everyday word."""
    for top, name in AQI_BANDS:
        if aqi <= top:
            return name
    return "hazardous"


def attach_air(stations: list[dict], payload, order: list[tuple[str, str, float, float]] | None = None) -> int:
    """Add `air` ({aqi, pm25, pm10, band}) to each station the Open-Meteo air-quality answer covers, extend its plain sentence, and flag hazardous
    air (AQI above 300) as an extreme. Returns how many stations got air data."""
    rows = payload if isinstance(payload, list) else [payload]
    by_id = {sid: row for (sid, _n, _la, _lo), row in zip(order or STATIONS, rows)}
    n = 0
    for s in stations:
        c = (by_id.get(s["id"]) or {}).get("current") or {}
        aqi = c.get("us_aqi")
        if aqi is None:
            continue
        band = aqi_band(aqi)
        shown = "500+" if aqi > 500 else str(round(aqi))  # the scale ends at 500; dust-storm model values can run far past it
        s["air"] = {"aqi": min(round(aqi), 500), "pm25": c.get("pm2_5"), "pm10": c.get("pm10"), "band": band}
        s["plain"] = f"{s['plain']}, air quality {band} (modelled index {shown})"
        if aqi > AQI_HAZARDOUS:
            s["extremes"] = [*s["extremes"], {"kind": "hazardous air", "value": float(min(round(aqi), 500)), "unit": "AQI", "text": f"modelled air quality index {shown}"}]
        n += 1
    return n


def parse(payload, stations: list[tuple[str, str, float, float]] | None = None) -> list[dict]:
    """Open-Meteo multi-location response → one dict per station (in STATIONS order)."""
    rows = payload if isinstance(payload, list) else [payload]
    out = []
    for (sid, name, lat, lon), row in zip(stations or STATIONS, rows):
        c = (row or {}).get("current") or {}
        if c.get("temperature_2m") is None:
            continue
        s = {"id": sid, "name": name, "lat": lat, "lon": lon, "temp": c.get("temperature_2m"), "feels": c.get("apparent_temperature"),
             "humidity": c.get("relative_humidity_2m"), "precip": c.get("precipitation"), "code": c.get("weather_code"),
             "cloud": c.get("cloud_cover"), "pressure": c.get("pressure_msl"), "wind": c.get("wind_speed_10m"), "gust": c.get("wind_gusts_10m"),
             "dir": c.get("wind_direction_10m"), "day": bool(c.get("is_day")), "time": (c.get("time") or "") + ("Z" if c.get("time") else "")}
        s["summary"] = describe(s["code"])
        s["plain"] = plain(s)
        s["extremes"] = extremes(s)
        out.append(s)
    return out


# --- fallback: MET Norway (api.met.no). Open-Meteo throttles Render's shared IP (429), so when it refuses we ask met.no for the same
# stations, one request each, and reshape the answer to Open-Meteo's `current` block so `parse` is reused. No gusts/feels-like there.
METNO_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
METNO_UA = "chronicle/1.3 (+https://chronos-oracle-public.pages.dev)"
_METNO_CODES = {
    "clearsky": 0, "fair": 1, "partlycloudy": 2, "cloudy": 3, "fog": 45,
    "lightrain": 61, "rain": 63, "heavyrain": 65, "lightsleet": 66, "sleet": 66, "heavysleet": 67,
    "lightsnow": 71, "snow": 73, "heavysnow": 75,
    "lightrainshowers": 80, "rainshowers": 81, "heavyrainshowers": 82,
    "lightsleetshowers": 85, "sleetshowers": 85, "heavysleetshowers": 86,
    "lightsnowshowers": 85, "snowshowers": 85, "heavysnowshowers": 86,
}


def metno_current(payload: dict) -> dict:
    """One met.no locationforecast answer → an Open-Meteo-style {"current": {...}} (empty current if unusable)."""
    try:
        ts = payload["properties"]["timeseries"][0]
        inst = ts["data"]["instant"]["details"]
    except (KeyError, IndexError, TypeError):
        return {}
    nxt = ts["data"].get("next_1_hours") or {}
    symbol = ((nxt.get("summary") or {}).get("symbol_code") or "")
    base, _, phase = symbol.partition("_")
    thunder = "thunder" in base
    code = 95 if thunder else _METNO_CODES.get(base)
    wind = inst.get("wind_speed")
    return {"current": {
        "time": ts["time"].rstrip("Z")[:16], "temperature_2m": inst.get("air_temperature"), "relative_humidity_2m": inst.get("relative_humidity"),
        "precipitation": (nxt.get("details") or {}).get("precipitation_amount"), "weather_code": code, "cloud_cover": inst.get("cloud_area_fraction"),
        "pressure_msl": inst.get("air_pressure_at_sea_level"), "wind_speed_10m": wind * 3.6 if wind is not None else None,
        "wind_direction_10m": inst.get("wind_from_direction"), "is_day": 0 if phase in ("night", "polartwilight") else 1}}


def fetch_metno(stations: list[tuple[str, str, float, float]], timeout: float = 15.0) -> list:
    """Fetch every station from met.no (sequentially, politely). Stations that fail are left empty so `parse` skips them."""
    import httpx
    out = []
    with httpx.Client(timeout=timeout, headers={"User-Agent": METNO_UA}) as client:
        for _sid, _name, lat, lon in stations:
            try:
                r = client.get(METNO_URL, params={"lat": round(lat, 4), "lon": round(lon, 4)})
                r.raise_for_status()
                out.append(metno_current(r.json()))
            except Exception:
                out.append({})
            time.sleep(0.05)
    return out


def store(stations: list[dict]) -> None:
    with _lock:
        _cache.update(at=datetime.now(timezone.utc), stations=stations)


def snapshot() -> dict:
    with _lock:
        at, stations = _cache["at"], list(_cache["stations"])
    return {"updated": at.isoformat() if at else None, "age_s": (datetime.now(timezone.utc) - at).total_seconds() if at else None, "stations": stations}


def reset() -> None:
    with _lock:
        _cache.update(at=None, stations=[])


def briefing_line(stations: list[dict] | None = None) -> str | None:
    """One line for briefings: how many stations, the hottest and coldest, and any extremes. None when there is no data yet."""
    sts = stations if stations is not None else snapshot()["stations"]
    sts = [s for s in sts if s.get("temp") is not None]
    if not sts:
        return None
    hot, cold = max(sts, key=lambda s: s["temp"]), min(sts, key=lambda s: s["temp"])
    ext = [f"{s['name']} ({e['text']}, {e['kind']})" for s in sts for e in s["extremes"]]
    line = f"WORLD WEATHER ({len(sts)} stations): hottest {hot['name']} {hot['temp']:.0f}°C, coldest {cold['name']} {cold['temp']:.0f}°C"
    air = [s for s in sts if s.get("air")]
    if air:
        worst = max(air, key=lambda s: s["air"]["aqi"])
        line += f"; worst air quality {worst['name']} (modelled index {worst['air']['aqi']}, {worst['air']['band']})"
    return line + (f"; extremes now: {', '.join(ext[:4])}." if ext else "; no extremes right now.")


_points: dict[tuple[float, float], tuple[float, dict]] = {}
POINT_TTL_S = 600
POINT_TIMEOUT_S = 4.0  # someone is waiting on the screen: two services, 4 seconds each at most
_primary_down_until = 0.0  # after a failure the first service is skipped for a while instead of making everyone wait for it


def fetch_point(lat: float, lon: float) -> dict | None:
    """Current weather at one place (a visitor's "home"). Coordinates are rounded to ~1 km, answers cached 10 min, nothing stored."""
    import httpx
    key = (round(lat, 2), round(lon, 2))
    hit = _points.get(key)
    if hit and time.monotonic() - hit[0] < POINT_TTL_S:
        return hit[1]
    global _primary_down_until
    home = [("HOME", "Home", key[0], key[1])]
    try:
        if time.monotonic() < _primary_down_until:
            raise httpx.ConnectError("skipped: failed a moment ago")
        r = httpx.get(URL, timeout=POINT_TIMEOUT_S, headers={"User-Agent": METNO_UA},
                      params={"latitude": key[0], "longitude": key[1], "current": CURRENT, "wind_speed_unit": "kmh", "timezone": "GMT"})
        r.raise_for_status()
        parsed = parse([r.json()], home)  # the station parser, for one place
    except httpx.HTTPError:
        if time.monotonic() >= _primary_down_until:
            _primary_down_until = time.monotonic() + 300
        parsed = parse(fetch_metno(home, POINT_TIMEOUT_S), home)
    if not parsed:
        return None
    if len(_points) > 500:
        _points.clear()
    _points[key] = (time.monotonic(), parsed[0])
    return parsed[0]
