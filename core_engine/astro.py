"""
CHRONICLE — astronomy kernel (pure math, no I/O).

- Long-term precession: IAU 2006 (Capitaine et al. 2003, "P03") angles ζA, zA, θA.
  Accurate to arcseconds over a few centuries and arcminutes within ±5000 yr — ample
  for pole-star / monument-alignment forensics. It is a polynomial fit, not a rigorous
  long-term theory, and degrades outside that window: still qualitatively right for
  single-epoch checks out to ~13,000 yr (validated in tests/test_astro.py against
  Thuban/Vega), but not for closing a full ~25,772 yr precession cycle. Do not extend
  this file's callers past roughly ±10,000 yr without switching to a long-term series
  (e.g. Vondrák et al. 2011) instead.
- Proper motion: linear space motion in RA/Dec (Hipparcos pmRA* includes cos δ).
- Equal-area sky sectors: 6 declination bands of equal area × 8 RA slices = 48.
- Satellite passes: SGP4 (TEME) → Earth-fixed via GMST → topocentric az/el,
  range-rate and Doppler.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

ARCSEC = math.pi / (180 * 3600)
DEG = math.pi / 180
C_KM_S = 299_792.458
EARTH_RADIUS_KM = 6378.137
EARTH_F = 1 / 298.257223563
OBLIQUITY_J2000 = 23.4392911 * DEG


# ─── Vectors ────────────────────────────────────────────────────────────────

def radec_to_vec(ra_deg: float, dec_deg: float) -> tuple[float, float, float]:
    ra, dec = ra_deg * DEG, dec_deg * DEG
    return (math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec))


def vec_to_radec(v) -> tuple[float, float]:
    x, y, z = v
    r = math.sqrt(x * x + y * y + z * z)
    ra = math.degrees(math.atan2(y, x)) % 360.0
    dec = math.degrees(math.asin(max(-1.0, min(1.0, z / r))))
    return ra, dec


def separation_deg(ra1, dec1, ra2, dec2) -> float:
    a, b = radec_to_vec(ra1, dec1), radec_to_vec(ra2, dec2)
    dot = sum(p * q for p, q in zip(a, b))
    cross = math.sqrt(sum(c * c for c in (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])))
    return math.degrees(math.atan2(cross, dot))


def _rz(a):
    c, s = math.cos(a), math.sin(a)
    return ((c, s, 0.0), (-s, c, 0.0), (0.0, 0.0, 1.0))


def _ry(a):
    c, s = math.cos(a), math.sin(a)
    return ((c, 0.0, -s), (0.0, 1.0, 0.0), (s, 0.0, c))


def _mul(a, b):
    return tuple(tuple(sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3)) for i in range(3))


def _apply(m, v):
    return tuple(sum(m[i][k] * v[k] for k in range(3)) for i in range(3))


def _transpose(m):
    return tuple(tuple(m[j][i] for j in range(3)) for i in range(3))


# ─── Precession & proper motion ─────────────────────────────────────────────

def _centuries(year: float) -> float:
    return (year - 2000.0) / 100.0


def precession_matrix(year: float):
    """J2000 mean equator/equinox → mean equator/equinox of `year` (IAU 2006 P03)."""
    t = _centuries(year)
    zeta = (2.650545 + t * (2306.083227 + t * (0.2988499 + t * (0.01801828 + t * (-0.000005971 + t * -0.0000003173))))) * ARCSEC
    z = (-2.650545 + t * (2306.077181 + t * (1.0927348 + t * (0.01826837 + t * (-0.000028596 + t * -0.0000002904))))) * ARCSEC
    theta = (t * (2004.191903 + t * (-0.4294934 + t * (-0.04182264 + t * (-0.000007089 + t * -0.0000001274))))) * ARCSEC
    return _mul(_rz(-z), _mul(_ry(theta), _rz(-zeta)))


def apply_proper_motion(ra_deg, dec_deg, pm_ra_mas_yr, pm_dec_mas_yr, years: float) -> tuple[float, float]:
    """Linear proper motion in the J2000 frame. pm_ra includes the cos(dec) factor (Hipparcos convention)."""
    if not pm_ra_mas_yr and not pm_dec_mas_yr:
        return ra_deg, dec_deg
    dec = dec_deg + (pm_dec_mas_yr or 0.0) * years / 3.6e6
    cosd = max(1e-9, math.cos(dec_deg * DEG))
    ra = ra_deg + (pm_ra_mas_yr or 0.0) * years / 3.6e6 / cosd
    return ra % 360.0, max(-90.0, min(90.0, dec))


def star_at_epoch(ra_deg, dec_deg, pm_ra, pm_dec, year: float) -> dict:
    """Position of a J2000 catalogue star at `year`.

    sky_ra/sky_dec: where it sits among the stars (J2000 frame, proper motion only) — for plotting.
    ra/dec:         coordinates an observer of that year would measure (mean equinox of date).
    """
    sky_ra, sky_dec = apply_proper_motion(ra_deg, dec_deg, pm_ra, pm_dec, year - 2000.0)
    ra, dec = vec_to_radec(_apply(precession_matrix(year), radec_to_vec(sky_ra, sky_dec)))
    return {"sky_ra": sky_ra, "sky_dec": sky_dec, "ra": ra, "dec": dec,
            "pm_shift_arcsec": separation_deg(ra_deg, dec_deg, sky_ra, sky_dec) * 3600}


def pole_of_date(year: float) -> tuple[float, float]:
    """North celestial pole of `year`, expressed in J2000 RA/Dec (i.e. which stars it points at)."""
    return vec_to_radec(_apply(_transpose(precession_matrix(year)), (0.0, 0.0, 1.0)))


def equatorial_to_ecliptic(ra_deg, dec_deg) -> tuple[float, float, float]:
    x, y, z = radec_to_vec(ra_deg, dec_deg)
    ce, se = math.cos(OBLIQUITY_J2000), math.sin(OBLIQUITY_J2000)
    return (x, y * ce + z * se, -y * se + z * ce)


# ─── Equal-area sky sectors ─────────────────────────────────────────────────

SECTOR_BANDS = 6
SECTOR_SLICES = 8
_BAND_EDGES = [math.degrees(math.asin(-1 + 2 * i / SECTOR_BANDS)) for i in range(SECTOR_BANDS + 1)]


def sector_of(ra_deg: float, dec_deg: float) -> str:
    """Sector id like 'B3-R05' (band 0 = south pole cap … band 5 = north)."""
    s = math.sin(max(-90.0, min(90.0, dec_deg)) * DEG)
    band = min(SECTOR_BANDS - 1, int((s + 1) / 2 * SECTOR_BANDS))
    slc = min(SECTOR_SLICES - 1, int((ra_deg % 360.0) / (360.0 / SECTOR_SLICES)))
    return f"B{band}-R{slc:02d}"


def sector_bounds(sector_id: str) -> dict:
    band, slc = int(sector_id[1]), int(sector_id[-2:])
    w = 360.0 / SECTOR_SLICES
    return {"ra_min": slc * w, "ra_max": (slc + 1) * w, "dec_min": _BAND_EDGES[band], "dec_max": _BAND_EDGES[band + 1]}


def all_sectors() -> list[str]:
    return [f"B{b}-R{s:02d}" for b in range(SECTOR_BANDS) for s in range(SECTOR_SLICES)]


def galactic_latitude(ra_deg: float, dec_deg: float) -> float:
    """Galactic latitude b (deg) from J2000 RA/Dec (NGP at RA 192.85948, Dec 27.12825)."""
    ngp_ra, ngp_dec = 192.85948 * DEG, 27.12825 * DEG
    ra, dec = ra_deg * DEG, dec_deg * DEG
    sinb = math.sin(dec) * math.sin(ngp_dec) + math.cos(dec) * math.cos(ngp_dec) * math.cos(ra - ngp_ra)
    return math.degrees(math.asin(max(-1.0, min(1.0, sinb))))


# ─── Satellites: SGP4 → topocentric ─────────────────────────────────────────

def _jd(dt: datetime) -> tuple[float, float]:
    from sgp4.api import jday
    dt = dt.astimezone(timezone.utc)
    return jday(dt.year, dt.month, dt.day, dt.hour, dt.minute, dt.second + dt.microsecond / 1e6)


def gmst_rad(jd: float, fr: float) -> float:
    """Greenwich mean sidereal time (IAU 1982)."""
    t = ((jd - 2451545.0) + fr) / 36525.0
    g = 67310.54841 + (876600 * 3600 + 8640184.812866) * t + 0.093104 * t * t - 6.2e-6 * t ** 3
    return (g % 86400.0) / 240.0 * DEG


def _geodetic_to_ecef(lat_deg, lon_deg, alt_km):
    lat, lon = lat_deg * DEG, lon_deg * DEG
    e2 = EARTH_F * (2 - EARTH_F)
    n = EARTH_RADIUS_KM / math.sqrt(1 - e2 * math.sin(lat) ** 2)
    return ((n + alt_km) * math.cos(lat) * math.cos(lon),
            (n + alt_km) * math.cos(lat) * math.sin(lon),
            (n * (1 - e2) + alt_km) * math.sin(lat))


@dataclass
class LookAngle:
    time: datetime
    az_deg: float
    el_deg: float
    range_km: float
    range_rate_km_s: float


def look_angle(sat, when: datetime, lat, lon, alt_m=0.0) -> LookAngle | None:
    jd, fr = _jd(when)
    err, r, v = sat.sgp4(jd, fr)
    if err:
        return None
    g = gmst_rad(jd, fr)
    cg, sg = math.cos(g), math.sin(g)
    # TEME → pseudo Earth-fixed (polar motion ignored: < 20 m)
    rx, ry, rz = cg * r[0] + sg * r[1], -sg * r[0] + cg * r[1], r[2]
    omega = 7.292115e-5
    vx = cg * v[0] + sg * v[1] + omega * ry
    vy = -sg * v[0] + cg * v[1] - omega * rx
    vz = v[2]
    ox, oy, oz = _geodetic_to_ecef(lat, lon, alt_m / 1000.0)
    dx, dy, dz = rx - ox, ry - oy, rz - oz
    rng = math.sqrt(dx * dx + dy * dy + dz * dz)
    la, lo = lat * DEG, lon * DEG
    east = -math.sin(lo) * dx + math.cos(lo) * dy
    north = -math.sin(la) * math.cos(lo) * dx - math.sin(la) * math.sin(lo) * dy + math.cos(la) * dz
    up = math.cos(la) * math.cos(lo) * dx + math.cos(la) * math.sin(lo) * dy + math.sin(la) * dz
    return LookAngle(when, math.degrees(math.atan2(east, north)) % 360.0, math.degrees(math.asin(up / rng)), rng,
                     (dx * vx + dy * vy + dz * vz) / rng)


def doppler_hz(f0_hz: float, range_rate_km_s: float) -> float:
    return -f0_hz * range_rate_km_s / C_KM_S


def satrec(line1: str, line2: str):
    from sgp4.api import Satrec
    return Satrec.twoline2rv(line1, line2)


def _steps_to_skip(el_deg: float, step_s: int, low_orbit: bool) -> int:
    """How many scan steps a satellite this far below the horizon can safely jump. In low orbit its elevation climbs from below -20 degrees to
    the horizon in well over four minutes, so jumping four cannot miss a pass; the scan stays on the same grid, so results are identical."""
    return max(1, 240 // step_s) if low_orbit and el_deg < -20.0 else 1


def find_passes(sat, start: datetime, hours: float, lat, lon, alt_m=0.0, min_el=10.0, step_s=20) -> list[dict]:
    """Passes whose peak elevation ≥ min_el. Times refined to ~1 s."""
    passes, t, end = [], start, start + timedelta(hours=hours)
    prev = look_angle(sat, t, lat, lon, alt_m)
    aos = None
    best: LookAngle | None = None
    low_orbit = sat.no_kozai * 1440 / (2 * math.pi) > 11.0  # revolutions a day

    def refine(a: datetime, b: datetime, rising: bool) -> datetime:
        for _ in range(12):
            mid = a + (b - a) / 2
            la = look_angle(sat, mid, lat, lon, alt_m)
            if la is None:
                break
            if (la.el_deg > 0) == rising:
                b = mid
            else:
                a = mid
        return b if rising else a

    while t < end:
        t2 = t + timedelta(seconds=step_s * (1 if prev is None else _steps_to_skip(prev.el_deg, step_s, low_orbit)))
        cur = look_angle(sat, t2, lat, lon, alt_m)
        if cur is None or prev is None:
            t, prev = t2, cur
            continue
        if prev.el_deg <= 0 < cur.el_deg:
            aos = refine(t, t2, True)
            best = cur
        if aos and cur.el_deg > 0 and (best is None or cur.el_deg > best.el_deg):
            best = cur
        if aos and prev.el_deg > 0 >= cur.el_deg:
            los = refine(t, t2, False)
            # Refine TCA: range-rate crosses zero near peak elevation.
            a, b = best.time - timedelta(seconds=step_s), best.time + timedelta(seconds=step_s)
            for _ in range(20):
                mid = a + (b - a) / 2
                la = look_angle(sat, mid, lat, lon, alt_m)
                if la.range_rate_km_s < 0:
                    a = mid
                else:
                    b = mid
            tca = look_angle(sat, a, lat, lon, alt_m)
            if tca.el_deg >= min_el:
                passes.append({"aos": aos, "tca": tca.time, "los": los, "max_el_deg": round(tca.el_deg, 1),
                               "tca_az_deg": round(tca.az_deg, 1), "duration_s": round((los - aos).total_seconds())})
            aos, best = None, None
        t, prev = t2, cur
    return passes
