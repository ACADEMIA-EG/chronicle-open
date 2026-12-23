#!/usr/bin/env python3
"""Builds interface_ui/src/data/masers.json: the measured spiral-arm tracers for the Milky Way map.

Source: Reid, M. J. et al. 2019, ApJ 885, 131, "Trigonometric parallaxes of high-mass star-forming regions: our view of the Milky Way"
(VizieR J/ApJ/885/131, CDS): about 200 maser sources next to young massive stars, whose distances were measured directly by radio
interferometry (VLBA, VERA and others). Each row is [name, galactic longitude l, galactic latitude b, parallax in milliarcseconds, arm code].

The distance of a source is 1 / parallax (a parallax of 0.25 mas is 4 kpc). The catalogue gives no per-source uncertainties in this table, and
for small parallaxes the true uncertainty is large: the map says so. Positions are checked against the galactic coordinates written in each source's name.

    python3 scripts/build_masers.py          (needs network; uses curl)
"""
import json
import math
import re
import subprocess
from datetime import date
from pathlib import Path

URL = "https://vizier.cds.unistra.fr/viz-bin/asu-tsv?-source=J/ApJ/885/131/table1&-out.max=400&-out=Name,RAJ2000,DEJ2000,plx,Arm"
OUT = Path(__file__).resolve().parents[1] / "interface_ui" / "src" / "data" / "masers.json"

# the IAU galactic frame (same constants as interface_ui/src/lib/measure.ts)
NGP_RA, NGP_DEC, L_NCP = math.radians(192.85948), math.radians(27.12825), math.radians(122.93192)


def to_galactic(ra_deg: float, dec_deg: float) -> tuple[float, float]:
    a, d = math.radians(ra_deg), math.radians(dec_deg)
    sinb = math.sin(d) * math.sin(NGP_DEC) + math.cos(d) * math.cos(NGP_DEC) * math.cos(a - NGP_RA)
    y = math.cos(d) * math.sin(a - NGP_RA)
    x = math.sin(d) * math.cos(NGP_DEC) - math.cos(d) * math.sin(NGP_DEC) * math.cos(a - NGP_RA)
    return (math.degrees(L_NCP - math.atan2(y, x)) % 360, math.degrees(math.asin(max(-1, min(1, sinb)))))


def sexagesimal(text: str, hours: bool) -> float:
    sign = -1 if text.strip().startswith("-") else 1
    h, m, s = (abs(float(p)) for p in text.split())
    return sign * (h + m / 60 + s / 3600) * (15 if hours else 1)


def build() -> dict:
    raw = subprocess.run(["curl", "-s", "-m", "60", URL], capture_output=True, text=True).stdout
    lines = [ln.rstrip("\n") for ln in raw.splitlines() if ln.strip() and not ln.startswith("#")]
    header = lines[0].split("\t")
    rows = []
    for ln in lines[3:]:                                     # two header lines (names, units) and a dashed line
        rec = dict(zip(header, [c.strip() for c in ln.split("\t")]))
        if not rec.get("plx"):
            continue
        l, b = to_galactic(sexagesimal(rec["RAJ2000"], True), sexagesimal(rec["DEJ2000"], False))
        m = re.match(r"G(\d+\.\d+)([+-]\d+\.\d+)", rec["Name"])
        if m:                                                # the source's own name carries its galactic position: a check on our conversion
            dl = abs((l - float(m.group(1)) + 180) % 360 - 180)
            assert dl < 0.06 and abs(b - float(m.group(2))) < 0.06, (rec["Name"], l, b)
        rows.append([rec["Name"], round(l, 3), round(b, 3), float(rec["plx"]), rec["Arm"]])
    return {
        "source": "Reid et al. 2019, ApJ 885, 131 (VizieR J/ApJ/885/131, CDS): VLBI trigonometric parallaxes of high-mass star-forming regions (BeSSeL, VERA and others).",
        "built": date.today().isoformat(), "columns": ["name", "l", "b", "parallax_mas", "arm"], "rows": rows,
    }


if __name__ == "__main__":
    data = build()
    assert len(data["rows"]) > 180, len(data["rows"])
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(data['rows'])} sources written to {OUT} ({OUT.stat().st_size} bytes)")
