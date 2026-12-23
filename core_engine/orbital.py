"""
CHRONICLE — the orbital shell catalogue: public two-line elements for ~1,500 real objects.

The server only *catalogues* (fetch, dedupe, classify by shell, cache); the browser propagates positions with SGP4,
so the cost of animating a thousand satellites is paid by the viewer, not by the free-tier container. CelesTrak throttles
shared cloud IPs, so every group is cached (6 h) and a failed refresh keeps the previous copy of that group.
"""
import json
import logging
import math
import os
import threading
import time
from datetime import datetime, timedelta, timezone

import httpx

log = logging.getLogger("chronos.orbital")

GROUP_URL = "https://celestrak.org/NORAD/elements/gp.php?GROUP={group}&FORMAT=TLE"
HEADERS = {"User-Agent": "chronicle/1.3 (+https://chronos-oracle-public.pages.dev)"}
TTL_S = 6 * 3600

# (celestrak group, label, max objects) — ordered so rarer, more interesting groups win dedupe over the bulk constellations
GROUPS: list[tuple[str, str, int]] = [
    ("stations", "STATIONS", 60), ("visual", "BRIGHTEST", 200), ("weather", "WEATHER", 80), ("science", "SCIENCE", 120),
    ("gps-ops", "GPS", 40), ("galileo", "GALILEO", 40), ("glo-ops", "GLONASS", 40), ("beidou", "BEIDOU", 70),
    ("geo", "GEOSTATIONARY", 350), ("amateur", "AMATEUR", 120), ("starlink", "STARLINK", 700),
]

MU = 398600.4418  # km^3/s^2
EARTH_KM = 6378.137

# CelesTrak throttles shared cloud IPs (Render's connect-times-out on every group), so a snapshot taken from a machine it
# does talk to ships with the app. It is only used while nothing live is available, and its age is reported honestly.
SNAPSHOT = os.path.join(os.path.dirname(__file__), "data", "orbital_snapshot.json")

_lock = threading.Lock()
_groups: dict[str, dict] = {}  # label -> {"at": monotonic, "sats": [...]}
_state = {"refreshing": False, "last_error": None}


def parse_tle(text: str) -> list[tuple[str, str, str]]:
    """3-line TLE text → [(name, line1, line2)], skipping malformed blocks."""
    lines = [ln.rstrip() for ln in text.splitlines() if ln.strip()]
    out = []
    i = 0
    while i + 2 < len(lines):
        name, l1, l2 = lines[i].strip(), lines[i + 1], lines[i + 2]
        if l1.startswith("1 ") and l2.startswith("2 ") and len(l1) >= 69 and len(l2) >= 69:
            out.append((name, l1[:69], l2[:69]))
            i += 3
        else:
            i += 1
    return out


def describe(l2: str) -> dict:
    """Orbit class from line 2: inclination, mean motion → period, mean altitude, shell."""
    inc = float(l2[8:16])
    ecc = float("0." + l2[26:33].strip())
    n_rev_day = float(l2[52:63])
    period_min = 1440.0 / n_rev_day if n_rev_day > 0 else 0.0
    a = (MU * (period_min * 60 / (2 * math.pi)) ** 2) ** (1 / 3) if period_min else 0.0
    alt = a - EARTH_KM
    if alt < 2000:
        shell = "LEO"
    elif alt < 34000:
        shell = "MEO"
    elif alt < 37500 and ecc < 0.1:
        shell = "GEO"
    else:
        shell = "HEO"
    return {"inc": round(inc, 2), "period_min": round(period_min, 2), "alt_km": round(alt), "shell": shell}


def _fetch_group(group: str) -> list[tuple[str, str, str]]:
    r = httpx.get(GROUP_URL.format(group=group), timeout=httpx.Timeout(20.0, connect=5.0), headers=HEADERS)
    r.raise_for_status()
    return parse_tle(r.text)


def _stride(items: list, cap: int) -> list:
    if len(items) <= cap:
        return items
    step = len(items) / cap
    return [items[int(i * step)] for i in range(cap)]


def refresh(force: bool = False) -> int:
    """Refresh every stale group (one request each, politely spaced). Keeps old data for groups that fail. Returns objects held."""
    with _lock:
        if _state["refreshing"]:
            return total()
        _state["refreshing"] = True
    try:
        if not _groups:
            load_snapshot()  # a usable shell immediately; live groups replace it one by one as CelesTrak answers
        now = time.monotonic()
        failures = 0
        for group, label, cap in GROUPS:
            hit = _groups.get(label)
            if hit and not force and now - hit["at"] < TTL_S:
                continue
            try:
                sats = _stride(_fetch_group(group), cap)
            except httpx.ConnectTimeout as e:
                # CelesTrak is not reachable from here at all (it blocks Render's addresses): the other groups would each wait out the
                # same timeout, so give up on this round instead of tying a worker thread up for minutes.
                _state["last_error"] = type(e).__name__
                log.warning("CelesTrak unreachable (%s) — skipping the remaining groups this round", type(e).__name__)
                failures = len(GROUPS)
                break
            except (httpx.HTTPError, ValueError) as e:
                failures += 1
                _state["last_error"] = type(e).__name__
                log.warning("Orbital group %s failed (%s) — keeping %s", group, type(e).__name__, "previous copy" if hit else "nothing")
                time.sleep(1.0)
                continue
            _groups[label] = {"at": time.monotonic(), "sats": sats}
            time.sleep(0.6)  # be polite to a free public service
        if failures == len(GROUPS):
            if any(g.get("snapshot") for g in _groups.values()):
                log.warning("CelesTrak unreachable — serving the bundled orbital snapshot; next try in an hour")
                return total()
            raise RuntimeError("All orbital groups failed")  # the worker backs off and retries; any previous copy keeps being served
        return total()
    finally:
        _state["refreshing"] = False


def tle_epoch(l1: str) -> datetime:
    year = int(l1[18:20])
    year += 2000 if year < 57 else 1900
    return datetime(year, 1, 1, tzinfo=timezone.utc) + timedelta(days=float(l1[20:32]) - 1)


def export_snapshot() -> dict:
    """Current groups as plain JSON (used by scripts/refresh_orbital_snapshot.py)."""
    return {"generated": datetime.now(timezone.utc).isoformat(),
            "groups": {label: [list(s) for s in g["sats"]] for label, g in _groups.items()}}


def load_snapshot(path: str | None = None) -> int:
    """Fill any group that has no live data from the bundled snapshot. Returns objects loaded."""
    try:
        with open(path or SNAPSHOT) as f:
            snap = json.load(f)
    except (OSError, ValueError):
        return 0
    loaded = 0
    for _, label, _ in GROUPS:
        if label in _groups or label not in snap.get("groups", {}):
            continue
        sats = [tuple(s) for s in snap["groups"][label]]
        # `at` far in the past: any later successful live refresh replaces it immediately
        _groups[label] = {"at": time.monotonic() - TTL_S, "sats": sats, "snapshot": snap.get("generated")}
        loaded += len(sats)
    return loaded


def snapshot_tle(catnr: int, path: str | None = None) -> tuple[str, str] | None:
    """One object's elements from the bundled snapshot (any group), by NORAD number. Used when no live source answers."""
    try:
        with open(path or SNAPSHOT) as f:
            snap = json.load(f)
    except (OSError, ValueError):
        return None
    key = f"{catnr:05d}"
    for sats in snap.get("groups", {}).values():
        for _name, l1, l2 in sats:
            if l1[2:7] == key:
                return l1, l2
    return None


def total() -> int:
    return sum(len(g["sats"]) for g in _groups.values())


def catalog() -> dict:
    """Deduped catalogue for the browser: first group to claim a NORAD id keeps it."""
    seen: set[str] = set()
    sats = []
    counts: dict[str, int] = {}
    shells: dict[str, int] = {}
    newest = 0.0
    for _, label, _ in GROUPS:
        g = _groups.get(label)
        if not g:
            continue
        newest = max(newest, g["at"])
        for name, l1, l2 in g["sats"]:
            norad = l1[2:7].strip()
            if norad in seen:
                continue
            seen.add(norad)
            d = describe(l2)
            counts[label] = counts.get(label, 0) + 1
            shells[d["shell"]] = shells.get(d["shell"], 0) + 1
            sats.append([name, int(norad), label, d["shell"], d["alt_km"], d["inc"], d["period_min"], l1, l2])
    age = (time.monotonic() - newest) if newest else None
    snapshot = any(g.get("snapshot") for g in _groups.values())
    epochs = sorted(tle_epoch(s[7]) for s in sats[:: max(1, len(sats) // 50)]) if sats else []
    elements_age_days = round((datetime.now(timezone.utc) - epochs[len(epochs) // 2]).total_seconds() / 86400, 1) if epochs else None
    return {"ready": bool(sats), "refreshing": _state["refreshing"], "age_s": round(age) if age is not None else None,
            "source": "snapshot" if snapshot else "live", "elements_age_days": elements_age_days,
            "generated": datetime.now(timezone.utc).isoformat(), "count": len(sats), "groups": counts, "shells": shells,
            "fields": ["name", "norad", "group", "shell", "alt_km", "inc_deg", "period_min", "line1", "line2"], "sats": sats}
