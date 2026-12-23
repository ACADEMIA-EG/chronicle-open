#!/usr/bin/env python3
"""Refresh core_engine/data/orbital_snapshot.json from CelesTrak.

Render's shared IP is throttled by CelesTrak, so the app ships this snapshot and serves it while a live fetch is
impossible (the UI shows how old the elements are). Run from any machine CelesTrak talks to — your Mac, or the
scheduled GitHub Action (.github/workflows/orbital-snapshot.yml) — then commit:

    core_engine/venv/bin/python scripts/refresh_orbital_snapshot.py          # only fill groups the snapshot lacks
    core_engine/venv/bin/python scripts/refresh_orbital_snapshot.py --all    # re-download every group

CelesTrak answers 403 "GP data has not updated since your last successful download" if you ask for the same group
again within its 2-hour update window; that is not a ban, and a group that fails keeps its previous copy.
"""
import json
import os
import sys
import time

import httpx

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "core_engine"))
import orbital  # noqa: E402

refetch_all = "--all" in sys.argv
orbital.load_snapshot()  # start from what we already have; groups that fail below keep this copy
fresh = failed = 0
for group, label, cap in orbital.GROUPS:
    if label in orbital._groups and not refetch_all:
        continue
    try:
        sats = orbital._stride(orbital._fetch_group(group), cap)
    except (httpx.HTTPError, ValueError) as e:
        failed += 1
        print(f"  {label:<14} skipped ({type(e).__name__}) — keeping {len(orbital._groups.get(label, {}).get('sats', []))} existing")
        time.sleep(1)
        continue
    orbital._groups[label] = {"at": time.monotonic(), "sats": sats}
    fresh += 1
    print(f"  {label:<14} {len(sats)} objects")
    time.sleep(1)

# The radio beacons the pass predictor needs (ISS, NOAA-15/18/19): NOAA is in none of the catalogue groups, and Render cannot
# reach CelesTrak, so their elements ride along under a "BEACONS" key that only `orbital.snapshot_tle` reads.
import sdr  # noqa: E402

try:
    with open(orbital.SNAPSHOT) as f:
        previous = {l1[2:7]: (n_, l1, l2) for n_, l1, l2 in json.load(f).get("groups", {}).get("BEACONS", [])}
except (OSError, ValueError):
    previous = {}
beacons = []
for node, (catnr, _freq, _desc) in sdr.BEACONS.items():
    try:
        tle = sdr._fetch_celestrak(catnr)
        beacons.append((node, *tle))
        print(f"  BEACON {node:<8} fresh")
    except (httpx.HTTPError, ValueError, TypeError) as e:
        print(f"  BEACON {node:<8} skipped ({type(e).__name__}) — keeping previous")
        if f"{catnr:05d}" in previous:
            beacons.append(previous[f"{catnr:05d}"])
    time.sleep(1)
if beacons:
    orbital._groups["BEACONS"] = {"at": time.monotonic(), "sats": beacons}

n = orbital.total()
if not n:
    sys.exit("Nothing to write.")
os.makedirs(os.path.dirname(orbital.SNAPSHOT), exist_ok=True)
with open(orbital.SNAPSHOT, "w") as f:
    json.dump(orbital.export_snapshot(), f, separators=(",", ":"))
print(f"{n} objects ({fresh} groups refreshed, {failed} skipped) → {os.path.relpath(orbital.SNAPSHOT)} "
      f"({os.path.getsize(orbital.SNAPSHOT) // 1024} KB)")
