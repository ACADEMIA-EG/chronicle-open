#!/usr/bin/env python3
"""Build interface_ui/src/data/exoplanets.json from the NASA Exoplanet Archive (table `pscomppars`: one row per confirmed planet).

    python3 scripts/build_exoplanets.py                 # downloads the table itself
    python3 scripts/build_exoplanets.py planets.csv     # or reads a CSV you already have

Source: NASA Exoplanet Archive, https://exoplanetarchive.ipac.caltech.edu (operated by Caltech for NASA; please acknowledge it).
Output columns: name, host, method (index), year, period (days), a (AU), radius (Earth radii), mass (Earth masses), density (g/cm3),
equilibrium temperature (K), insolation (Earth = 1), distance (light-years), ra, dec (degrees), star temperature (K), star type, planets in system.
Planets with no known position or distance are dropped (they cannot be placed on the sky).
"""
import csv
import io
import json
import sys
import urllib.request
from datetime import date
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "interface_ui" / "src" / "data" / "exoplanets.json"
QUERY = ("select+pl_name,hostname,discoverymethod,disc_year,pl_orbper,pl_orbsmax,pl_rade,pl_bmasse,pl_dens,pl_eqt,pl_insol,sy_dist,ra,dec,st_teff,st_spectype,sy_pnum"
         "+from+pscomppars&format=csv")
URL = f"https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query={QUERY}"
PC_TO_LY = 3.26156


def num(v: str, digits: int):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return round(x, digits) if x == x else None


def main() -> None:
    text = Path(sys.argv[1]).read_text(encoding="utf-8") if len(sys.argv) > 1 else urllib.request.urlopen(URL, timeout=120).read().decode("utf-8")
    rows, methods = [], []
    for r in csv.DictReader(io.StringIO(text)):
        ra, dec, dist = num(r["ra"], 4), num(r["dec"], 4), num(r["sy_dist"], 3)
        if ra is None or dec is None or dist is None or not r["pl_name"]:
            continue
        m = r["discoverymethod"] or "Unknown"
        if m not in methods:
            methods.append(m)
        rows.append([r["pl_name"], r["hostname"], methods.index(m), int(r["disc_year"]) if r["disc_year"] else None,
                     num(r["pl_orbper"], 4), num(r["pl_orbsmax"], 4), num(r["pl_rade"], 3), num(r["pl_bmasse"], 3), num(r["pl_dens"], 3),
                     num(r["pl_eqt"], 1), num(r["pl_insol"], 3), round(dist * PC_TO_LY, 1), ra, dec, num(r["st_teff"], 0), (r["st_spectype"] or "")[:12],
                     int(r["sy_pnum"]) if r["sy_pnum"] else 1])
    rows.sort(key=lambda x: (x[1], x[5] if x[5] is not None else 1e9))
    doc = {
        "source": "NASA Exoplanet Archive (pscomppars)", "url": "https://exoplanetarchive.ipac.caltech.edu", "built": date.today().isoformat(),
        "methods": methods, "cols": ["name", "host", "method", "year", "period", "a", "radius", "mass", "density", "eqt", "insol", "ly", "ra", "dec", "teff", "sptype", "planets"],
        "rows": rows}
    try:  # same data as the committed file: keep its date so the weekly job does not commit a no-op
        old = json.loads(OUT.read_text(encoding="utf-8"))
        if {**old, "built": ""} == {**doc, "built": ""}:
            doc["built"] = old["built"]
    except (OSError, ValueError):
        pass
    OUT.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
    print(f"{len(rows)} planets around {len({r[1] for r in rows})} stars -> {OUT} ({OUT.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
