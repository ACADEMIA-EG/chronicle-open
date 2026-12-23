"""
CHRONICLE — global hazards (GDACS, the UN/EU Global Disaster Alert and Coordination System).

One public feed covers tropical cyclones, floods, volcanoes, droughts and wildfires everywhere on Earth (Africa, the Middle
East, Asia, the Americas, Oceania), each with an alert level (Green / Orange / Red = expected humanitarian impact).
Every advisory is stored as its own row (`GLOBAL_HAZARD`, id `GDACS-<type>-<event>-<episode>`) so the Chronicle can seal it
and a cyclone's track is simply its rows in time order. This module is the pure part: names, glosses, and reading a feature.
"""
from datetime import datetime, timezone

KINDS = {"TC": "tropical cyclone", "FL": "flood", "VO": "volcano", "DR": "drought", "WF": "wildfire"}
ALERTS = {"green": 1, "orange": 2, "red": 3}
_IMPACT = {1: "little humanitarian impact expected", 2: "a moderate humanitarian impact is possible", 3: "a high humanitarian impact is expected"}


def kind_of(code: str) -> str | None:
    return KINDS.get((code or "").upper())


def parse_time(text: str | None) -> datetime | None:
    if not text:
        return None
    dt = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    return dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def keep(feature: dict) -> bool:
    """Worth ingesting: every tropical cyclone, and any other hazard GDACS rates Orange or Red. Current events only."""
    p = feature.get("properties") or {}
    if kind_of(p.get("eventtype")) is None or str(p.get("iscurrent", "true")).lower() == "false":
        return False
    level = ALERTS.get(str(p.get("alertlevel", "")).lower(), 0)
    return p.get("eventtype") == "TC" or level >= 2


def read(feature: dict) -> dict | None:
    """GDACS feature → {id, event, episode, kind, name, alert, when, lat, lon, value, unit, country} (None if unusable)."""
    p = feature.get("properties") or {}
    coords = (feature.get("geometry") or {}).get("coordinates") or []
    code, kind = (p.get("eventtype") or "").upper(), kind_of(p.get("eventtype"))
    when = parse_time(p.get("datemodified") or p.get("todate") or p.get("fromdate"))
    if not kind or len(coords) < 2 or when is None or p.get("eventid") is None:
        return None
    sev = p.get("severitydata") or {}
    country = p.get("country") or ""
    name = (p.get("name") or "").strip() or (f"{kind.capitalize()} in {country}" if country else kind.capitalize())
    return {
        "id": f"GDACS-{code}-{p['eventid']}-{p.get('episodeid', 0)}", "event": f"GDACS-{code}-{p['eventid']}", "kind": kind, "name": name,
        "alert": str(p.get("alertlevel", "Green")).lower(), "when": when, "lat": float(coords[1]), "lon": float(coords[0]),
        "value": sev.get("severity") or None, "unit": sev.get("severityunit") or None, "country": country,
    }


def plain(kind: str, alert: str, value: float | None, unit: str | None, name: str = "") -> str:
    """One everyday sentence: what it is, how strong, what the alert colour means."""
    level = ALERTS.get(alert, 1)
    impact = f"GDACS rates it {alert.capitalize()}: {_IMPACT[level]}"
    if kind == "tropical cyclone":
        wind = f", winds up to {value:.0f} km/h" if value else ""
        return f"a tropical cyclone (a huge rotating storm over warm ocean, called a hurricane or typhoon in some regions){wind}; {impact}"
    if kind == "wildfire":
        area = f", about {value:,.0f} hectares burned" if value and unit == "ha" else ""
        return f"a large wildfire{area}; {impact}"
    if kind == "volcano":
        return f"a volcano showing notable activity; {impact}"
    if kind == "flood":
        return f"serious flooding; {impact}"
    if kind == "drought":
        return f"a severe drought; {impact}"
    return impact
