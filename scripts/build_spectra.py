#!/usr/bin/env python3
"""Builds interface_ui/src/data/spectra.json: measured transmission spectra (how much starlight a planet's air blocks at each colour) from the NASA Exoplanet Archive's `transitspec` table.

One dataset per planet: the single reference + instrument with the most wavelength points (at least MIN_POINTS), never a mix of papers.
Depths are (Rp/Rs)^2 in parts per million, from the archive's own Rp/Rs or transit-depth column; rows with neither are skipped.
Usage: python3 scripts/build_spectra.py       (needs network)
"""
from __future__ import annotations

import csv
import io
import json
import re
import urllib.parse
import subprocess
from collections import defaultdict
from datetime import date
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "interface_ui" / "src" / "data" / "spectra.json"
TAP = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync"
MIN_POINTS = 8
MAX_POINTS = 80                                                                 # bigger datasets are averaged into this many bins
MAX_DEPTH_PPM = 100_000                                                          # a planet blocking over 10% of its star is a unit slip in the archive, not a measurement


def tap(query: str) -> list[dict]:
    url = TAP + "?" + urllib.parse.urlencode({"query": query, "format": "csv"})
    out = subprocess.run(["curl", "-s", "-L", "-m", "180", url], capture_output=True, check=True).stdout.decode("utf-8")   # curl, like build_lightcurves.py: this Python has no CA bundle
    return list(csv.DictReader(io.StringIO(out)))


def num(x: str) -> float | None:
    try:
        return float(x) if x.strip() else None
    except ValueError:
        return None


def ref_text(html: str) -> tuple[str, str]:
    link = re.search(r"href=(\S+)", html)
    return re.sub(r"<[^>]+>", "", html).strip(), (link.group(1) if link else "")


def binned(pts: list[tuple]) -> list[tuple]:
    """Average neighbouring points (by wavelength, weighted by 1/error^2) into MAX_POINTS bins."""
    out = []
    n = len(pts)
    for i in range(MAX_POINTS):
        chunk = pts[i * n // MAX_POINTS:(i + 1) * n // MAX_POINTS]
        if not chunk:
            continue
        w = [1 / max(c[2], 1) ** 2 for c in chunk]
        out.append((round(sum(c[0] for c in chunk) / len(chunk), 4), round(sum(c[1] * wi for c, wi in zip(chunk, w)) / sum(w)), round(sum(w) ** -0.5)))
    return out


def main() -> None:
    rows = tap("select plntname,centralwavelng,bandwidth,plntransdep,plntransdeperr1,plntransdeperr2,plnratror,plnratrorerr1,plnratrorerr2,facility,instrument,plntranreflink from transitspec")
    groups: dict[tuple, list] = defaultdict(list)
    for r in rows:
        wl, ror, dep = num(r["centralwavelng"]), num(r["plnratror"]), num(r["plntransdep"])
        if wl is None:
            continue
        if ror is not None and ror > 0:
            e = max(abs(num(r["plnratrorerr1"]) or 0), abs(num(r["plnratrorerr2"]) or 0))
            ppm, err = ror * ror * 1e6, 2 * ror * e * 1e6
        elif dep is not None and dep > 0:
            e = max(abs(num(r["plntransdeperr1"]) or 0), abs(num(r["plntransdeperr2"]) or 0))
            ppm, err = dep * 1e4, e * 1e4                                             # the archive lists depth in percent
        else:
            continue
        label, link = ref_text(r["plntranreflink"])
        if ppm > MAX_DEPTH_PPM:
            continue
        groups[(r["plntname"], label, link)].append([round(wl, 4), round(ppm), round(err)])
    best: dict[str, tuple] = {}
    for (name, label, link), pts in groups.items():
        if len(pts) >= MIN_POINTS and (name not in best or len(pts) > len(best[name][2])):
            best[name] = (label, link, pts)
    spectra = {}
    for name, (label, link, pts) in sorted(best.items()):
        pts = sorted(set(map(tuple, pts)))
        if len(pts) > MAX_POINTS:
            pts = binned(pts)
        wls = [p[0] for p in pts]
        spectra[name] = {"reference": label, "link": link, "wavelengthMin": min(wls), "wavelengthMax": max(wls), "points": [list(p) for p in pts]}
    OUT.write_text(json.dumps({"source": "NASA Exoplanet Archive, transmission spectra table (transitspec)", "built": date.today().isoformat(), "spectra": spectra}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(spectra)} planets written to {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
