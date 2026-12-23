"""
CHRONICLE — NOAA SWPC planetary K-index (Epoch IV sense). One tiny public JSON, cached, never on a hot path.
"""
import logging
import threading
import time

import httpx

log = logging.getLogger("chronos.spaceweather")

URL = "https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json"
_cache: dict = {"at": 0.0, "value": None}
_lock = threading.Lock()


def storm_scale(kp: float) -> str:
    """NOAA geomagnetic storm scale: Kp 5 = G1 … Kp 9 = G5."""
    if kp >= 9: return "G5 extreme storm"
    if kp >= 8: return "G4 severe storm"
    if kp >= 7: return "G3 strong storm"
    if kp >= 6: return "G2 moderate storm"
    if kp >= 5: return "G1 minor storm"
    if kp >= 4: return "active"
    if kp >= 3: return "unsettled"
    return "quiet"


def parse_all(rows: list) -> list[dict]:
    """Every Kp reading, oldest first. NOAA publishes either [{"time_tag", "Kp", …}, …] (current) or
    [[header], [time, kp, …], …] (older); both are understood. Rows without a numeric Kp are skipped."""
    out = []
    for row in rows or []:
        try:
            if isinstance(row, dict):
                when, kp = row["time_tag"], float(row["Kp"])
            else:
                when, kp = row[0], float(row[1])
        except (ValueError, IndexError, TypeError, KeyError):
            continue
        out.append({"time": str(when), "kp": kp, "scale": storm_scale(kp)})
    return out


def parse(rows: list) -> dict | None:
    """The newest reading."""
    readings = parse_all(rows)
    return readings[-1] if readings else None


def refresh() -> dict | None:
    """Fetch now (≤5 s). Keeps the previous value if NOAA is unreachable."""
    try:
        r = httpx.get(URL, timeout=5.0, headers={"User-Agent": "chronicle/1.3 (+https://chronos-oracle-public.pages.dev)"})
        r.raise_for_status()
        value = parse(r.json())
    except Exception as e:  # a missing sense must never break a briefing
        log.warning("SWPC fetch failed: %s", type(e).__name__)
        return _cache["value"]
    with _lock:
        _cache.update(at=time.monotonic(), value=value or _cache["value"])
    return _cache["value"]


def get(max_age: float = 900.0, fetch: bool = True) -> dict | None:
    """Cached Kp. fetch=False → never touches the network (used by boot/genesis)."""
    if fetch and (not _cache["at"] or time.monotonic() - _cache["at"] > max_age):
        return refresh()
    return _cache["value"]
