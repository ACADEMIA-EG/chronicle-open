#!/usr/bin/env python3
"""Build interface_ui/src/data/stars.json from the HYG database (v4.x) — real positions, proper motions, distances, colours.

    curl -L -o hygdata_v41.csv https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv
    python3 scripts/build_star_catalogue.py /path/to/hygdata_v41.csv

HYG (David Nash, astronexus) merges Hipparcos, the Yale Bright Star Catalogue and Gliese; licence CC BY-SA 4.0
(https://github.com/astronexus/HYG-Database). We keep every star down to V = LIMIT and store the result compactly.
"""
import csv
import json
import math
import os
import sys

LIMIT = 5.0
OUT = os.path.join(os.path.dirname(__file__), "..", "interface_ui", "src", "data", "stars.json")
FIELDS = ["name", "ra_deg", "dec_deg", "vmag", "color", "pmra_mas_yr", "pmdec_mas_yr", "dist_ly", "hip", "designation"]
PC_TO_LY = 3.26156


def bv_to_hex(ci: float | None) -> str:
    """B−V colour index → approximate sRGB hex (Ballesteros temperature, Tanner Helland blackbody fit)."""
    if ci is None:
        return "ffffff"
    ci = max(-0.4, min(2.0, ci))
    t = 4600 * (1 / (0.92 * ci + 1.7) + 1 / (0.92 * ci + 0.62))
    k = t / 100
    r = 255 if k <= 66 else max(0, min(255, 329.698727446 * (k - 60) ** -0.1332047592))
    g = max(0, min(255, 99.4708025861 * math.log(k) - 161.1195681661)) if k <= 66 else max(0, min(255, 288.1221695283 * (k - 60) ** -0.0755148492))
    b = 255 if k >= 66 else (0 if k <= 19 else max(0, min(255, 138.5177312231 * math.log(k - 10) - 305.0447927307)))
    # blend toward white so faint stars stay readable on black
    mix = lambda c: int(round(c * 0.75 + 255 * 0.25))
    return f"{mix(r):02x}{mix(g):02x}{mix(b):02x}"


def num(v: str) -> float | None:
    try:
        return float(v)
    except ValueError:
        return None


def main(path: str) -> None:
    rows = []
    with open(path, newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            mag = num(r["mag"])
            if r["id"] == "0" or mag is None or mag > LIMIT:
                continue
            ra_h, dec = num(r["ra"]), num(r["dec"])
            if ra_h is None or dec is None:
                continue
            dist_pc = num(r["dist"])
            dist_ly = round(dist_pc * PC_TO_LY, 1) if dist_pc and dist_pc < 99999 else 0
            designation = (r["bayer"] and f"{r['bayer']} {r['con']}") or (r["flam"] and f"{r['flam']} {r['con']}") or ""
            rows.append([
                r["proper"].strip(), round(ra_h * 15, 4), round(dec, 4), round(mag, 2), bv_to_hex(num(r["ci"])),
                round(num(r["pmra"]) or 0, 1), round(num(r["pmdec"]) or 0, 1), dist_ly, int(r["hip"]) if r["hip"] else 0, designation.strip(),
            ])
    rows.sort(key=lambda x: x[3])
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump({
            "source": "HYG database v4.1 (Hipparcos + Yale Bright Star + Gliese), astronexus — https://github.com/astronexus/HYG-Database",
            "license": "CC BY-SA 4.0", "limit_vmag": LIMIT, "epoch": "J2000", "fields": FIELDS, "rows": rows,
        }, f, separators=(",", ":"))
    named = sum(1 for r in rows if r[0])
    print(f"{len(rows)} stars (V ≤ {LIMIT}), {named} with proper names → {os.path.relpath(OUT)} ({os.path.getsize(OUT) // 1024} KB)")
    have = {r[0].upper() for r in rows if r[0]}
    need = {"BETELGEUSE", "BELLATRIX", "ALNITAK", "ALNILAM", "MINTAKA", "SAIPH", "RIGEL", "SIRIUS", "PROCYON", "DUBHE", "MERAK", "PHECDA",
            "MEGREZ", "ALIOTH", "MIZAR", "ALKAID", "ACRUX", "GACRUX", "MIMOSA", "IMAI", "CAPH", "SCHEDAR", "CIH", "RUCHBAH", "SEGIN",
            "VEGA", "DENEB", "ALTAIR", "GRAFFIAS", "DSCHUBBA", "ANTARES", "SHAULA", "POLARIS", "THUBAN"}
    print("asterism/registry names missing from the catalogue:", sorted(need - have) or "none")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
