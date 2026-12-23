#!/usr/bin/env python3
"""Lesson code: which star marked north, and when? Run it from the repository's root: python3 lessons/moving-pole/pole.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "core_engine"))
import astro  # noqa: E402

# name: right ascension, declination (degrees, J2000), proper motion in each (thousandths of an arcsecond a year; Hipparcos)
STARS = {
    "Polaris": (37.9546, 89.2641, 44.48, -11.85),
    "Thuban": (211.0973, 64.3759, -56.52, 17.19),
    "Vega": (279.2347, 38.7837, 200.94, 286.23),
}


def distance_from_pole(star: str, year: float) -> float:
    """Degrees between a star and the north celestial pole in `year` (negative years are BCE)."""
    ra, dec, pm_ra, pm_dec = STARS[star]
    ra, dec = astro.apply_proper_motion(ra, dec, pm_ra, pm_dec, year - 2000)
    return astro.separation_deg(*astro.pole_of_date(year), ra, dec)


def closest_year(star: str, start: int, stop: int, step: int = 10) -> tuple[int, float]:
    """The year in [start, stop] when `star` was nearest the pole, and how near."""
    year = min(range(start, stop + 1, step), key=lambda y: distance_from_pole(star, y))
    return year, distance_from_pole(star, year)


if __name__ == "__main__":
    print("Degrees from the pole")
    print(f"{'year':>6} " + " ".join(f"{s:>8}" for s in STARS))
    for y in (-3000, -2560, -1000, 0, 1000, 2000, 3000):
        print(f"{y:>6} " + " ".join(f"{distance_from_pole(s, y):8.2f}" for s in STARS))
    for s, a, b in (("Thuban", -4000, 0), ("Polaris", 1500, 2600)):
        year, d = closest_year(s, a, b)
        print(f"{s} was or will be nearest the pole around {year}: {d:.2f} degrees")
