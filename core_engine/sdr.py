"""
CHRONICLE — Epoch V: SDR pass prediction & Data Dissonance validation.

There is no RF hardware attached to this server — that is a physical dongle at
whatever machine hosts Chronicle, which a coding session cannot supply. What
this module provides is the other half of the "bite the air" protocol: it
predicts, from real TLEs (SGP4) and real orbital mechanics (Doppler), exactly
when and at what frequency each tracked beacon should be audible from the
ground station, so that any real SDR reading — submitted via POST
/api/sdr/observations by rtl_sdr, GNU Radio, or by hand — can be checked
against physics and flagged Data_Dissonance if it disagrees.

Beacons tracked: ISS (voice/APRS downlink) and NOAA-15/18/19 (APT weather fax),
all with public, stable, well-known downlink frequencies and CelesTrak TLEs.
"""
import logging
import os
import time
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy.orm import Session

import astro
from models import SdrPass, UniversalNode

log = logging.getLogger("chronos.sdr")

LOOKAHEAD_HOURS = 48
MIN_ELEVATION_DEG = 15.0
FREQ_TOLERANCE_HZ = 2000.0  # allows for receiver drift/calibration; beyond this → Data_Dissonance
PASS_TIME_TOLERANCE_S = 30  # observation must fall within [aos - tol, los + tol]

# Ground station: real, documented default (Royal Observatory, Greenwich — the
# reference meridian). Override for the actual host location.
GROUND_LAT = float(os.getenv("GROUND_STATION_LAT", "51.4769"))
GROUND_LON = float(os.getenv("GROUND_STATION_LON", "-0.0005"))
GROUND_ALT_M = float(os.getenv("GROUND_STATION_ALT_M", "45"))

# node_id -> (CelesTrak catalog number, beacon frequency Hz, human description)
BEACONS: dict[str, tuple[int, float, str]] = {
    "ISS": (25544, 145.800e6, "ISS (Zarya) — voice/APRS downlink"),
    "NOAA-15": (25338, 137.620e6, "NOAA-15 APT weather fax"),
    "NOAA-18": (28654, 137.9125e6, "NOAA-18 APT weather fax"),
    "NOAA-19": (33591, 137.100e6, "NOAA-19 APT weather fax"),
}
TLE_URL = "https://celestrak.org/NORAD/elements/gp.php?CATNR={catnr}&FORMAT=TLE"


HEADERS = {"User-Agent": "chronicle/1.3 (+https://chronos-oracle-public.pages.dev)"}
ISS_CATNR = 25544
TLE_TTL_S = 6 * 3600  # TLEs change slowly; CelesTrak asks clients not to poll more than every ~2 h
_TLE_CACHE: dict[int, tuple[float, tuple[str, str]]] = {}


_CELESTRAK_DOWN_UNTIL = 0.0  # monotonic time before which CelesTrak is not tried again (it blocks Render's addresses)
CELESTRAK_BACKOFF_S = 2 * 3600


def _fetch_celestrak(catnr: int) -> tuple[str, str] | None:
    global _CELESTRAK_DOWN_UNTIL
    if time.monotonic() < _CELESTRAK_DOWN_UNTIL:
        raise httpx.ConnectError("CelesTrak skipped: unreachable a moment ago")  # straight to the other sources, no 20 s wait
    try:
        r = httpx.get(TLE_URL.format(catnr=catnr), timeout=httpx.Timeout(20.0, connect=5.0), headers=HEADERS)
    except httpx.ConnectTimeout:  # a blocked address just times out; other failures (403, a reset) do not switch CelesTrak off
        _CELESTRAK_DOWN_UNTIL = time.monotonic() + CELESTRAK_BACKOFF_S
        raise
    r.raise_for_status()
    lines = [ln.strip() for ln in r.text.splitlines() if ln.strip()]
    if len(lines) < 3 or not lines[1].startswith("1 ") or not lines[2].startswith("2 "):
        return None
    return lines[1], lines[2]


def _fetch_wheretheiss(catnr: int) -> tuple[str, str] | None:
    """ISS-only second source (the same service the ISS telemetry worker already uses)."""
    if catnr != ISS_CATNR:
        return None
    r = httpx.get(f"https://api.wheretheiss.at/v1/satellites/{catnr}/tles", timeout=15.0, headers=HEADERS)
    r.raise_for_status()
    d = r.json()
    l1, l2 = str(d.get("line1", "")).strip(), str(d.get("line2", "")).strip()
    return (l1, l2) if l1.startswith("1 ") and l2.startswith("2 ") else None


def fetch_tle(catnr: int) -> tuple[str, str] | None:
    """Current TLE, cached for TLE_TTL_S. Falls back to a second source (ISS) and then to a
    stale cached copy, so a throttled upstream degrades predictions instead of stopping them."""
    now = time.monotonic()
    hit = _TLE_CACHE.get(catnr)
    if hit and now - hit[0] < TLE_TTL_S:
        return hit[1]
    try:
        tle = _fetch_celestrak(catnr)
    except httpx.HTTPError as primary_err:
        tle = None
        try:
            tle = _fetch_wheretheiss(catnr)
        except httpx.HTTPError:
            pass
        if tle is None and hit is None:
            # No live source and nothing cached (a fresh boot on a network CelesTrak blocks): the bundled snapshot is
            # at most a few days old, which is plenty for pass prediction, and far better than predicting nothing.
            import orbital
            tle = orbital.snapshot_tle(catnr)
            if tle is not None:
                log.warning("CelesTrak failed for %d (%s) — used the bundled orbital snapshot", catnr, type(primary_err).__name__)
        elif tle is not None:
            log.warning("CelesTrak failed for %d (%s) — used wheretheiss.at", catnr, type(primary_err).__name__)
        if tle is None:
            if hit:
                log.warning("TLE refresh failed for %d (%s) — using cached copy", catnr, type(primary_err).__name__)
                return hit[1]
            raise
    if tle is not None:
        _TLE_CACHE[catnr] = (now, tle)
    return tle


_PLACE_CACHE: dict[tuple, tuple[float, list[dict]]] = {}


def passes_for_place(lat: float, lon: float, hours: int = 24) -> dict:
    """Passes of every tracked beacon over (lat, lon) in the next `hours` (peak ≥ MIN_ELEVATION_DEG), soonest first. Cached 10 min."""
    key = (lat, lon, hours)
    hit = _PLACE_CACHE.get(key)
    if hit and time.monotonic() - hit[0] < 600:
        return {"lat": lat, "lon": lon, "passes": hit[1]}
    now = datetime.now(timezone.utc)
    out = []
    for node, (catnr, freq, desc) in BEACONS.items():
        try:
            tle = fetch_tle(catnr)
        except httpx.HTTPError:
            tle = None
        if tle is None:
            continue
        sat = astro.satrec(*tle)
        for p in astro.find_passes(sat, now, hours, lat, lon, 0.0, min_el=MIN_ELEVATION_DEG):
            out.append({"node_id": node, "description": desc, "beacon_freq_hz": freq, "aos": p["aos"].isoformat(), "tca": p["tca"].isoformat(),
                        "los": p["los"].isoformat(), "max_el_deg": round(p["max_el_deg"], 0)})
    out.sort(key=lambda p: p["aos"])
    if len(_PLACE_CACHE) > 300:
        _PLACE_CACHE.clear()
    _PLACE_CACHE[key] = (time.monotonic(), out)
    return {"lat": lat, "lon": lon, "passes": out}


def tle_epoch(line1: str) -> datetime:
    year = int(line1[18:20])
    year += 2000 if year < 57 else 1900
    day_of_year = float(line1[20:32])
    return datetime(year, 1, 1, tzinfo=timezone.utc) + timedelta(days=day_of_year - 1)


def predict_node(db: Session, node_id: str, catnr: int, freq_hz: float, now: datetime) -> int:
    """Fetch the current TLE and store any newly-visible passes. Returns count stored."""
    tle = fetch_tle(catnr)
    if tle is None:
        log.warning("No usable TLE for %s (catalog %d)", node_id, catnr)
        return 0
    sat = astro.satrec(*tle)
    epoch = tle_epoch(tle[0])

    if not db.get(UniversalNode, node_id) and node_id.startswith("NOAA"):
        db.add(UniversalNode(node_id=node_id, name=node_id.replace("-", " "), node_type="signal_emitting_kinetic_node",
                             signal_frequency_mhz=freq_hz / 1e6, data_source="NORAD_TLE",
                             description=f"Polar weather satellite. {BEACONS[node_id][2]}."))
        db.commit()

    passes = astro.find_passes(sat, now, LOOKAHEAD_HOURS, GROUND_LAT, GROUND_LON, GROUND_ALT_M, min_el=MIN_ELEVATION_DEG)
    stored = 0
    # The same physical pass re-predicted at a later `now` lands a few ms/s off, so dedupe by TCA proximity, not id.
    known = [t if t.tzinfo else t.replace(tzinfo=timezone.utc)
             for (t,) in db.query(SdrPass.tca).filter(SdrPass.node_id == node_id)]
    for p in passes:
        pass_id = f"{node_id}:{p['aos'].isoformat()}"
        if db.get(SdrPass, pass_id) or any(abs((p["tca"] - t).total_seconds()) < 600 for t in known):
            continue
        known.append(p["tca"])
        tca_look = astro.look_angle(sat, p["tca"], GROUND_LAT, GROUND_LON, GROUND_ALT_M)
        aos_look = astro.look_angle(sat, p["aos"], GROUND_LAT, GROUND_LON, GROUND_ALT_M)
        db.add(SdrPass(
            pass_id=pass_id, node_id=node_id, beacon_freq_hz=freq_hz, aos=p["aos"], tca=p["tca"], los=p["los"],
            max_el_deg=p["max_el_deg"], tca_az_deg=p["tca_az_deg"],
            tca_doppler_hz=astro.doppler_hz(freq_hz, tca_look.range_rate_km_s),
            aos_doppler_hz=astro.doppler_hz(freq_hz, aos_look.range_rate_km_s),
            ground_lat=GROUND_LAT, ground_lon=GROUND_LON, tle_epoch=epoch,
        ))
        stored += 1
    db.commit()
    return stored


def refresh_predictions(db: Session, now: datetime | None = None) -> int:
    """Refresh predicted passes for every tracked beacon. Raises only if every beacon fails."""
    now = now or datetime.now(timezone.utc)
    # synchronize_session=False: skip in-Python re-evaluation against identity-mapped
    # objects (SQLite round-trips DateTime(timezone=True) as naive, which breaks that
    # evaluator's naive-vs-aware comparison) — just issue the DELETE directly.
    db.query(SdrPass).filter(SdrPass.los < now - timedelta(hours=1)).delete(synchronize_session=False)
    db.commit()
    total = failures = 0
    for node_id, (catnr, freq, _) in BEACONS.items():
        try:
            total += predict_node(db, node_id, catnr, freq, now)
        except Exception as e:
            failures += 1
            log.warning("Prediction failed for %s: %s: %s", node_id, type(e).__name__, str(e)[:160])
    if failures == len(BEACONS):
        raise RuntimeError("All SDR beacon predictions failed")
    return total


def _expected_freq_at(node_id: str, when: datetime, beacon_freq_hz: float) -> float | None:
    """Recompute the Doppler-shifted frequency for `node_id` at an arbitrary instant (fresh TLE)."""
    catnr = BEACONS.get(node_id, (None,))[0]
    if catnr is None:
        return None
    tle = fetch_tle(catnr)
    if tle is None:
        return None
    look = astro.look_angle(astro.satrec(*tle), when, GROUND_LAT, GROUND_LON, GROUND_ALT_M)
    if look is None or look.el_deg < 0:
        return None
    return beacon_freq_hz + astro.doppler_hz(beacon_freq_hz, look.range_rate_km_s)


def validate_observation(db: Session, node_id: str, freq_hz: float, observed_at: datetime) -> dict:
    """Check a real SDR reading against the predicted pass at `observed_at`.

    Returns {pass_id, expected_freq_hz, freq_delta_hz, dissonance, reason}.
    dissonance=True when no pass was predicted for this window, or the reading
    is outside FREQ_TOLERANCE_HZ of the Doppler-corrected beacon frequency —
    the Sovereign Logic Gate: prioritise the physical RF sensor over the API model.
    """
    if observed_at.tzinfo is None:  # defend against a naive datetime from any caller
        observed_at = observed_at.replace(tzinfo=timezone.utc)
    tol = timedelta(seconds=PASS_TIME_TOLERANCE_S)
    candidate = (db.query(SdrPass)
                .filter(SdrPass.node_id == node_id, SdrPass.aos <= observed_at + tol, SdrPass.los >= observed_at - tol)
                .order_by(SdrPass.tca).first())
    if candidate is None:
        return {"pass_id": None, "expected_freq_hz": None, "freq_delta_hz": None, "dissonance": True,
                "reason": "No predicted pass for this node at this time — signal unexplained by tracked beacons."}

    expected = _expected_freq_at(node_id, observed_at, candidate.beacon_freq_hz)
    if expected is None:
        # TLE unreachable right now: fall back to the pass's TCA Doppler as a coarse check.
        expected = candidate.beacon_freq_hz + candidate.tca_doppler_hz
    delta = freq_hz - expected
    dissonant = abs(delta) > FREQ_TOLERANCE_HZ
    return {
        "pass_id": candidate.pass_id, "expected_freq_hz": round(expected, 1), "freq_delta_hz": round(delta, 1),
        "dissonance": dissonant,
        "reason": (f"Reading {delta:+.0f} Hz from predicted Doppler track (tolerance ±{FREQ_TOLERANCE_HZ:.0f} Hz)."
                   if dissonant else None),
    }
