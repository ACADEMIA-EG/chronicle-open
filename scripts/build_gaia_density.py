#!/usr/bin/env python3
"""Builds interface_ui/src/data/gaia_density.json: a coarse map of how many Gaia DR3 stars lie in each patch of the galactic plane around the Sun.

Gaia holds ~1.8 billion sources; we ask the archive for a uniform random sample (random_index < SAMPLE) of those with a distance good to ~20%
(parallax_over_error > 5), count them per CELL_LY square of the plane (heliocentric X toward the galactic centre, Y toward l = 90 deg), and keep the
counts, never the stars. Scaling counts by TOTAL / SAMPLE estimates how many such stars Gaia holds per cell. Reach is only a few thousand light-years.
Usage: python3 scripts/build_gaia_density.py [SAMPLE]      (needs network; the archive takes a few minutes)
"""
from __future__ import annotations

import csv
import io
import json
import subprocess
import sys
import time
from datetime import date
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "interface_ui" / "src" / "data" / "gaia_density.json"
URL = "https://gea.esac.esa.int/tap-server/tap/sync"
TOTAL = 1_811_709_771            # Gaia DR3 gaia_source rows
CELL_LY = 500
EXTENT_LY = 12_000               # cells reach this far from the Sun in X and Y
LY_PER_PC = 3.26156


def curl(args: list[str]) -> str:
    return subprocess.run(["curl", "-s", "-L", "-m", "120", *args], capture_output=True, check=True).stdout.decode("utf-8")


def ask(q: str) -> list[dict]:
    """Runs the query as an async TAP job (the sync endpoint gives up after ~40 s) and returns its CSV rows."""
    base = "https://gea.esac.esa.int/tap-server/tap/async"
    head = subprocess.run(["curl", "-s", "-i", "-m", "120", "--data-urlencode", "QUERY=" + q, "-d", "REQUEST=doQuery&LANG=ADQL&FORMAT=csv&PHASE=RUN", base], capture_output=True, check=True).stdout.decode("utf-8", "replace")
    loc = [ln.split(":", 1)[1].strip() for ln in head.splitlines() if ln.lower().startswith("location:")]
    if not loc:
        raise SystemExit("no job created: " + head[:300])
    job = loc[0].replace("http://", "https://")
    while True:
        phase = curl([job + "/phase"]).strip()
        print("job", phase, flush=True)
        if phase in ("COMPLETED", "ERROR", "ABORTED"):
            break
        time.sleep(15)
    if phase != "COMPLETED":
        raise SystemExit(curl([job + "/error"])[:400])
    return list(csv.DictReader(io.StringIO(curl(["-m", "300", job + "/results/result"]))))


def main() -> None:
    sample = int(sys.argv[1]) if len(sys.argv) > 1 else 20_000_000
    d = f"(1000.0 / parallax * {LY_PER_PC})"
    q = (f"select floor({d} * cos(radians(b)) * cos(radians(l)) / {CELL_LY}) as ix, floor({d} * cos(radians(b)) * sin(radians(l)) / {CELL_LY}) as iy, count(*) as n "
         f"from gaiadr3.gaia_source where random_index < {sample} and parallax_over_error > 5 and parallax > {1000 * LY_PER_PC / EXTENT_LY:.4f} "
         "group by ix, iy")
    cells = [[int(float(r["ix"])), int(float(r["iy"])), int(r["n"])] for r in ask(q)]
    half = EXTENT_LY // CELL_LY
    cells = [c for c in cells if -half <= c[0] < half and -half <= c[1] < half]
    cells.sort()
    OUT.write_text(json.dumps({"source": "ESA Gaia DR3 (gaia_source), random sample, parallax_over_error > 5", "built": date.today().isoformat(), "cellLy": CELL_LY, "extentLy": EXTENT_LY,
                               "sample": sample, "total": TOTAL, "sampled": sum(c[2] for c in cells), "cells": cells}, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(cells)} cells, {sum(c[2] for c in cells):,} sampled stars written to {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
