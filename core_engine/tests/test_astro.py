import math
import random
from datetime import datetime, timezone

import pytest

import astro

# Real Hipparcos J2000 catalogue values (RA, Dec, pmRA*, pmDec, mas/yr).
POLARIS = (37.9546, 89.2641, 44.48, -11.85)
THUBAN = (211.0973, 64.3759, -56.52, 17.19)
VEGA = (279.2347, 38.7837, 200.94, 286.23)


def _pole_separation(star, year):
    pole_ra, pole_dec = astro.pole_of_date(year)
    ra, dec = astro.apply_proper_motion(*star, year - 2000.0)
    return astro.separation_deg(pole_ra, pole_dec, ra, dec)


def test_precession_matches_known_history():
    # Thuban was pole star for the Old Kingdom pyramids, ~2800 BC.
    assert _pole_separation(THUBAN, -2800) < 0.3
    # Vega is the historical "future pole star" but never passes directly through the
    # pole this cycle — real astronomy puts its closest approach at ~5-7 deg, c. 13500 CE.
    closest = min(_pole_separation(VEGA, y) for y in range(13000, 14000, 50))
    assert 4.0 < closest < 8.0
    # Polaris is unusually close to the pole right now (within ~1 deg) — historically rare.
    assert _pole_separation(POLARIS, 2000) < 1.0
    assert _pole_separation(POLARIS, 2100) < _pole_separation(POLARIS, 2000)  # still closing in


def test_precession_radius_matches_obliquity_within_valid_range():
    # The P03 polynomial (like all short-term precession theories) is only valid within
    # a few millennia of J2000 — see astro.precession_matrix's docstring. Within that
    # window the pole traces a circle of angular radius = the obliquity of the ecliptic
    # (23.44 deg), so no two dates within ±5000 yr should separate by more than ~2x that.
    ra0, dec0 = astro.pole_of_date(2000)
    seps = [astro.separation_deg(ra0, dec0, *astro.pole_of_date(y)) for y in range(-3000, 8000, 250)]
    assert max(seps) < 2 * 23.44 + 1.0
    assert max(seps) > 20.0  # and it's not just sitting still either


def test_star_at_epoch_date_frame_places_pole_star_near_dec_90():
    # "ra"/"dec" are mean-equator-of-date coordinates: a pole star's declination in ITS
    # OWN era's frame is ~90 by definition (that frame's pole is dec=90 in that frame).
    at = astro.star_at_epoch(*THUBAN, -2800)
    assert at["dec"] > 89.7
    # Sanity: the *sky* position (J2000 frame, proper motion only) is not near the pole.
    assert abs(at["sky_dec"] - 90) > 20


def test_proper_motion_zero_is_identity():
    assert astro.apply_proper_motion(10.0, 20.0, 0.0, 0.0, 5000) == (10.0, 20.0)


def test_sectors_are_equal_area_and_cover_the_sky():
    rng = random.Random(1)
    counts = {}
    for _ in range(20000):
        # Uniform on the sphere: dec by arcsin, not linear.
        dec = math.degrees(math.asin(rng.uniform(-1, 1)))
        ra = rng.uniform(0, 360)
        counts[astro.sector_of(ra, dec)] = counts.get(astro.sector_of(ra, dec), 0) + 1
    assert set(counts) == set(astro.all_sectors())
    values = list(counts.values())
    assert max(values) / min(values) < 1.5  # roughly uniform density confirms equal area


def test_sector_bounds_roundtrip():
    for sid in astro.all_sectors():
        b = astro.sector_bounds(sid)
        mid_ra = (b["ra_min"] + b["ra_max"]) / 2
        mid_dec = max(-89.9, min(89.9, (b["dec_min"] + b["dec_max"]) / 2))
        assert astro.sector_of(mid_ra, mid_dec) == sid


def test_galactic_latitude_of_known_points():
    # Galactic center (Sgr A*, ~17h45m, -29deg) sits at b≈0.
    assert abs(astro.galactic_latitude(266.417, -29.008)) < 1.0
    # NGP itself is b=90.
    assert astro.galactic_latitude(192.85948, 27.12825) > 89.9


@pytest.fixture
def iss_sat():
    # A real, recent ISS TLE (frozen — deterministic test, no network).
    l1 = "1 25544U 98067A   26267.14191496  .00009634  00000+0  18116-3 0  9999"
    l2 = "2 25544  51.6318 170.3464 0004691 174.6338 185.4701 15.49258637587098"
    return astro.satrec(l1, l2)


def test_look_angle_and_doppler_sign(iss_sat):
    now = datetime(2026, 9, 24, 12, 0, tzinfo=timezone.utc)
    passes = astro.find_passes(iss_sat, now, 48, 51.4769, -0.0005, 45, min_el=10)
    assert passes, "expected at least one ISS pass over 48h from Greenwich"
    p = passes[0]
    assert p["aos"] < p["tca"] < p["los"]
    assert 0 < p["max_el_deg"] <= 90
    assert p["duration_s"] > 60

    tca_look = astro.look_angle(iss_sat, p["tca"], 51.4769, -0.0005, 45)
    assert abs(tca_look.range_rate_km_s) < 0.05  # range-rate ≈ 0 at closest approach
    aos_look = astro.look_angle(iss_sat, p["aos"], 51.4769, -0.0005, 45)
    assert aos_look.range_rate_km_s < 0  # approaching at AOS
    los_look = astro.look_angle(iss_sat, p["los"], 51.4769, -0.0005, 45)
    assert los_look.range_rate_km_s > 0  # receding at LOS

    # Doppler: approaching → positive shift (frequency up); receding → negative.
    assert astro.doppler_hz(145.8e6, aos_look.range_rate_km_s) > 0
    assert astro.doppler_hz(145.8e6, los_look.range_rate_km_s) < 0


def test_look_angle_none_for_bad_propagation(iss_sat):
    # Absurdly far future date pushes SGP4 out of its valid range → error code.
    far = datetime(2100, 1, 1, tzinfo=timezone.utc)
    assert astro.look_angle(iss_sat, far, 0, 0) is None


def test_skipping_far_below_the_horizon_finds_exactly_the_same_passes(iss_sat, monkeypatch):
    from datetime import datetime, timezone
    start = datetime(2024, 1, 1, tzinfo=timezone.utc)
    places = [(51.5, 0.0), (6.5, 3.4), (-33.9, 151.2), (0.0, -78.5), (64.1, -21.9)]
    fast = [astro.find_passes(iss_sat, start, 48, *p, min_el=1.0) for p in places]
    monkeypatch.setattr(astro, "_steps_to_skip", lambda *a: 1)
    assert fast == [astro.find_passes(iss_sat, start, 48, *p, min_el=1.0) for p in places] and sum(map(len, fast)) > 20
