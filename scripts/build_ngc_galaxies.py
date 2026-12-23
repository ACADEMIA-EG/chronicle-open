#!/usr/bin/env python3
"""Build interface_ui/src/data/galaxies-ngc.json from OpenNGC (https://github.com/mattiaverga/OpenNGC, CC-BY-SA 4.0, Mattia Verga et al.).

    python3 scripts/build_ngc_galaxies.py                      # downloads NGC.csv + addendum.csv itself
    python3 scripts/build_ngc_galaxies.py NGC.csv addendum.csv # or reads copies you already have

Keeps real galaxies (type G) that are bright (B <= 14), have a redshift velocity of at least 600 km/s (nearer than that the
velocity says more about the galaxy's own motion than its distance), and are not already in data/galaxies.ts (same place, 0.25 degrees).
Distance = velocity / 70 km/s per Mpc (an ESTIMATE, labelled as such in the app); width = apparent major axis x distance.
The output is a derivative of OpenNGC and therefore also CC-BY-SA 4.0: keep the attribution in the file header and the README.
"""
import csv
import io
import json
import math
import re
import sys
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "interface_ui" / "src" / "data" / "galaxies-ngc.json"
NAMED = ROOT / "interface_ui" / "src" / "data" / "galaxies.ts"
BASE = "https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/"
H0 = 70.0           # km/s per Mpc
MPC_TO_MLY = 3.26156
MAX_B = 14.0
MIN_VEL = 600.0
# Members of a nearby cluster share the cluster's distance: their velocities scatter by +-1,000 km/s from the cluster's own motions, which would smear them over 100 million light-years.
CLUSTERS = [(1, "Virgo", 187.7, 12.4, 8.0, 2800.0, 54.0), (2, "Fornax", 54.6, -35.45, 5.0, 2500.0, 62.0)]  # (flag, name, ra, dec, radius deg, max velocity, million light-years)
KINDS = ["spiral", "barred spiral", "elliptical", "lenticular", "irregular"]


def kind_of(hubble: str):
    h = hubble.strip()
    if not h:
        return None
    if h.startswith("SB") or h.startswith("SAB"):
        return 1
    if h.startswith("S0") or h.startswith("E-S0"):
        return 3
    if h.startswith("S"):
        return 4 if h in ("Sm", "Sd-m") else 0
    if h.startswith("E"):
        return 2
    if h.startswith("I"):
        return 4
    return None


def sex(v: str, hours: bool) -> float:
    sign = -1 if v.startswith("-") else 1
    d, m, s = (float(x) for x in v.lstrip("+-").split(":"))
    return sign * (d + m / 60 + s / 3600) * (15 if hours else 1)


def sep(ra1, dec1, ra2, dec2) -> float:
    a, b, c, d = map(math.radians, (ra1, dec1, ra2, dec2))
    x = math.sin(b) * math.sin(d) + math.cos(b) * math.cos(d) * math.cos(a - c)
    return math.degrees(math.acos(max(-1.0, min(1.0, x))))


def named_positions():
    pat = re.compile(r"^\s*g\('[^']*',\s*'[^']*',\s*\[[^\]]*\],\s*(-?[\d.]+),\s*(-?[\d.]+),")
    out = []
    for line in NAMED.read_text(encoding="utf-8").splitlines():
        m = pat.match(line)
        if m:
            out.append((float(m.group(1)), float(m.group(2))))
    return out


def read(arg_path, name):
    if arg_path:
        return Path(arg_path).read_text(encoding="utf-8")
    return urllib.request.urlopen(BASE + name, timeout=120).read().decode("utf-8")


def tidy(name: str) -> str:
    m = re.match(r"^(NGC|IC)(\d+)(\w*)$", name)
    return f"{m.group(1)}{int(m.group(2))}{m.group(3)}" if m else name


def main() -> None:
    texts = [read(sys.argv[1] if len(sys.argv) > 1 else None, "NGC.csv"), read(sys.argv[2] if len(sys.argv) > 2 else None, "addendum.csv")]
    named = named_positions()
    assert len(named) > 50, "could not read the named galaxies"
    rows, seen = [], set()
    for text in texts:
        for r in csv.DictReader(io.StringIO(text), delimiter=";"):
            if r["Type"] != "G" or not r["B-Mag"] or not r["RadVel"] or not r["MajAx"]:
                continue
            try:
                b, vel, maj = float(r["B-Mag"]), float(r["RadVel"]), float(r["MajAx"])
                ra, dec = sex(r["RA"], True), sex(r["Dec"], False)
            except ValueError:
                continue
            kind = kind_of(r["Hubble"])
            if b > MAX_B or vel < MIN_VEL or maj <= 0 or kind is None:
                continue
            if any(sep(ra, dec, nr, nd) < 0.25 for nr, nd in named):
                continue
            gid = tidy(r["Name"])
            if gid in seen:
                continue
            seen.add(gid)
            mly, how = vel / H0 * MPC_TO_MLY, 0
            for flag, _n, cr, cd, rad, vmax, cmly in CLUSTERS:
                if vel < vmax and sep(ra, dec, cr, cd) < rad:
                    mly, how = cmly, flag
                    break
            kly = mly * 1000 * math.tan(math.radians(maj / 60))
            mn = float(r["MinAx"]) if r["MinAx"] else None
            ratio = round(min(1.0, mn / maj), 2) if mn else None
            pa = int(float(r["PosAng"])) if r["PosAng"] else None
            common = (r["Common names"] or "").split(",")[0].strip()
            rows.append([gid, common, int(r["M"]) if r["M"] else 0, round(ra, 3), round(dec, 3), round(mly, 1), kind, round(kly, 1), pa, ratio, round(b, 1), how])
    rows.sort(key=lambda x: x[10])
    OUT.write_text(json.dumps({
        "source": "OpenNGC (https://github.com/mattiaverga/OpenNGC), Mattia Verga et al., CC-BY-SA 4.0; distances estimated here from redshift velocity with H0 = 70 km/s/Mpc",
        "license": "CC-BY-SA-4.0", "built": date.today().isoformat(), "kinds": KINDS, "how": ["estimated from its redshift velocity", "taken as the Virgo Cluster's distance, which it belongs to", "taken as the Fornax Cluster's distance, which it belongs to"],
        "cols": ["id", "name", "m", "ra", "dec", "mly", "kind", "kly", "pa", "axis", "bmag", "how"], "rows": rows}, separators=(",", ":")), encoding="utf-8")
    print(f"{len(rows)} galaxies -> {OUT} ({OUT.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
