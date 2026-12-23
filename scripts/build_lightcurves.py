#!/usr/bin/env python3
"""Builds interface_ui/src/data/lightcurves.json: real transit light curves for well-measured transiting planets.

For each planet in PLANETS the script finds the host star's Kepler (long cadence) or TESS (2-minute) light curves in NASA's MAST archive,
flattens slow trends in the star's brightness, folds every transit on the planet's orbit (period and mid-transit time from the NASA Exoplanet
Archive) and averages the folded data into about 90 bins. A planet is kept only when the dip is measured clearly (signal-to-noise of 8 or more).
What is stored is MEASURED brightness, in parts per million below the star's normal level; the picture the app draws is that data, not a model.

    python3 scripts/build_lightcurves.py [--cache DIR] [Planet name ...]       (needs network and numpy; uses curl)

Data: Kepler and TESS light curves from MAST (STScI); orbit parameters from the NASA Exoplanet Archive. Credit both.
"""
from concurrent.futures import ThreadPoolExecutor
import json
import subprocess
import sys
import urllib.parse
from datetime import date
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fitsmini import read_bintable  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "interface_ui" / "src" / "data" / "lightcurves.json"
PLANETS = [
    "HD 209458 b", "HD 189733 b", "WASP-12 b", "WASP-18 b", "WASP-43 b", "WASP-121 b", "WASP-76 b", "KELT-9 b", "TrES-2 b", "TrES-3 b", "HAT-P-7 b", "HAT-P-11 b",
    "Kepler-5 b", "Kepler-6 b", "Kepler-7 b", "Kepler-8 b", "Kepler-10 b", "Kepler-12 b", "Kepler-17 b", "Kepler-4 b", "Kepler-9 b", "Kepler-9 c", "Kepler-16 b", "Kepler-20 b", "Kepler-37 b", "Kepler-36 b",
    "55 Cnc e", "GJ 1214 b", "GJ 436 b", "LHS 1140 b", "pi Men c", "HD 219134 b", "HD 97658 b", "CoRoT-2 b", "WASP-39 b", "WASP-17 b", "WASP-33 b", "HD 149026 b", "XO-1 b",
    "TOI-700 d", "TRAPPIST-1 b", "Kepler-22 b", "Kepler-452 b", "Kepler-186 f", "K2-18 b", "Kepler-1649 b", "Kepler-138 d", "Kepler-11 e",
]
MIN_SNR = 8.0
BINS = 90


def curl(args: list[str], timeout: int = 120) -> bytes:
    for attempt in range(3):
        r = subprocess.run(["curl", "-s", "-L", "-m", str(timeout), *args], capture_output=True)
        if r.returncode == 0 and r.stdout:
            return r.stdout
    return b""


def mast(service: str, params: dict, pagesize: int = 500) -> list[dict]:
    req = json.dumps({"service": service, "params": params, "format": "json", "pagesize": pagesize, "page": 1, "removenullcolumns": True})
    out = curl(["-H", "Content-Type: application/x-www-form-urlencoded", "--data-urlencode", "request=" + req, "https://mast.stsci.edu/api/v0/invoke"], 120)
    try:
        return json.loads(out)["data"]
    except Exception:  # noqa: BLE001
        return []


def archive(names: list[str]) -> dict[str, dict]:
    quoted = ",".join("'" + n.replace("'", "''") + "'" for n in names)
    q = f"select pl_name,hostname,ra,dec,pl_orbper,pl_tranmid,pl_trandur,pl_trandep,pl_rade from pscomppars where pl_name in ({quoted})"
    url = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync?" + urllib.parse.urlencode({"query": q, "format": "json"})
    return {r["pl_name"]: r for r in json.loads(curl([url], 120))}


def _products(obsids: list, suffix: str) -> list[str]:
    """Data URIs of the files ending in `suffix` for several observations; MAST is slow, so ask for them in parallel."""
    with ThreadPoolExecutor(8) as ex:
        got = ex.map(lambda i: [p["dataURI"] for p in mast("Mast.Caom.Products", {"obsid": i}, 400) if p["productFilename"].endswith(suffix)], obsids)
    return [u for g in got for u in g]


def files_for(ra: float, dec: float) -> tuple[str, list[str]]:
    """The host's light-curve files at MAST: Kepler long cadence if it has them, else a few TESS sectors. Returns (mission, [data URIs])."""
    obs = [o for o in mast("Mast.Caom.Cone", {"ra": ra, "dec": dec, "radius": 0.004}, 1000)
           if o.get("dataproduct_type") == "timeseries" and o.get("obs_collection") in ("Kepler", "TESS")]
    kep = [o for o in obs if o["obs_collection"] == "Kepler" and 1000 < (o.get("t_exptime") or 0) < 2500]
    if kep:
        uris = _products([o["obsid"] for o in kep], "_llc.fits")
        if uris:
            return "Kepler", sorted(set(uris))
    tess = [o for o in obs if o["obs_collection"] == "TESS"]
    uris = sorted(set(_products([o["obsid"] for o in tess], "_lc.fits")))
    if len(uris) > 6:                                         # a few sectors spread across the mission is plenty
        uris = [uris[int(i)] for i in np.linspace(0, len(uris) - 1, 6)]
    return ("TESS", uris) if uris else ("", [])


def load(uri: str, cache: Path) -> tuple[np.ndarray, np.ndarray] | None:
    f = cache / uri.rsplit("/", 1)[-1]
    if not f.exists() or f.stat().st_size < 1000:
        data = curl(["https://mast.stsci.edu/api/v0.1/Download/file?uri=" + uri], 180)
        if not data.startswith(b"SIMPLE"):
            return None
        f.write_bytes(data)
    h, c = read_bintable(f.read_bytes())
    if not c or "TIME" not in c:
        return None
    t = c["TIME"].astype(float) + float(h.get("BJDREFI", 0)) + float(h.get("BJDREFF", 0))
    flux = c.get("PDCSAP_FLUX")
    q = c.get("SAP_QUALITY", c.get("QUALITY"))
    if flux is None or q is None:
        return None
    ok = np.isfinite(t) & np.isfinite(flux) & (q == 0)
    t, flux = t[ok], flux[ok].astype(float)
    if len(t) < 100:
        return None
    return t, flux / np.median(flux)


def flatten(t: np.ndarray, f: np.ndarray, period: float, t0: float, dur: float) -> np.ndarray:
    """Divide out slow changes in the star's brightness: a running median of the out-of-transit points over a window much longer than a transit."""
    ph = ((t - t0 + period / 2) % period) - period / 2
    out = np.abs(ph) > 0.9 * dur
    win = max(1.0, 4 * dur)
    edges = np.arange(t.min(), t.max() + win / 4, win / 4)
    idx = np.digitize(t[out], edges)
    cen, med = [], []
    for k in np.unique(idx):
        sel = out & (np.digitize(t, edges) == k)
        if sel.sum() >= 8:
            cen.append(np.median(t[sel])); med.append(np.median(f[sel]))
    if len(cen) < 3:
        return f
    return f / np.interp(t, cen, med)


def fold(t: np.ndarray, f: np.ndarray, period: float, t0: float, dur_h: float) -> dict | None:
    ph = (((t - t0 + period / 2) % period) - period / 2) * 24                      # hours from mid-transit
    half = min(period * 12, max(3.0 * dur_h, 4.0))
    sel = np.abs(ph) <= half
    ph, f2, tt = ph[sel], f[sel], t[sel]
    oot = np.abs(ph) > 0.75 * dur_h
    if oot.sum() < 200:
        return None
    sig = 1.4826 * np.median(np.abs(f2[oot] - np.median(f2[oot])))
    keep = (f2 < 1 + 5 * sig) & (f2 > 1 - 12 * sig - 0.05)                         # drop upward spikes; keep real dips
    ph, f2, tt = ph[keep], f2[keep], tt[keep]
    base = np.mean(f2[np.abs(ph) > 0.75 * dur_h])                                   # mean, like the bins: the clip above is one-sided, so a median would leave the wings offset
    f2 = f2 / base
    inn = np.abs(ph) < 0.25 * dur_h
    if inn.sum() < 10:
        return None
    sigma = np.std(f2[np.abs(ph) > 0.75 * dur_h])
    depth = 1 - f2[inn].mean()
    snr = depth / (sigma / np.sqrt(inn.sum()))
    epochs = np.unique(np.round((tt[inn] - t0) / period))
    edges = np.linspace(-half, half, BINS + 1)
    rows = []
    for a, b in zip(edges[:-1], edges[1:]):
        s = (ph >= a) & (ph < b)
        if s.sum() < 3:
            continue
        rows.append([round(float((a + b) / 2), 3), int(round((f2[s].mean() - 1) * 1e6)), int(round(f2[s].std() / np.sqrt(s.sum()) * 1e6))])
    return {"windowHours": round(float(half), 2), "depthPpm": int(round(depth * 1e6)), "snr": round(float(snr), 1), "transits": int(len(epochs)), "bins": rows}


def build(names: list[str], cache: Path) -> dict:
    meta = archive(names)
    out = {}
    for name in names:
        m = meta.get(name)
        if not m or None in (m["pl_orbper"], m["pl_tranmid"], m["pl_trandur"]):
            print(f"{name}: no ephemeris in the archive, skipped"); continue
        period, t0, dur_h = float(m["pl_orbper"]), float(m["pl_tranmid"]), float(m["pl_trandur"])
        memo = cache / f"files_{m['hostname'].replace(' ', '_')}.json"                   # the file list per host, so a rerun does not ask MAST again
        if memo.exists():
            mission, uris = json.loads(memo.read_text())
        else:
            mission, uris = files_for(float(m["ra"]), float(m["dec"]))
            if uris:
                memo.write_text(json.dumps([mission, uris]))
        if not uris:
            print(f"{name}: no Kepler/TESS light curves, skipped"); continue
        ts, fs = [], []
        with ThreadPoolExecutor(8) as ex:                                           # fetch the files in parallel; load() below then reads them from the cache
            list(ex.map(lambda u: load(u, cache), uris))
        for u in uris:
            got = load(u, cache)
            if got:
                t, f = got
                fs.append(flatten(t, f, period, t0, dur_h / 24)); ts.append(t)
        if not ts:
            print(f"{name}: files unreadable, skipped"); continue
        res = fold(np.concatenate(ts), np.concatenate(fs), period, t0, dur_h)
        if not res or res["snr"] < MIN_SNR or res["depthPpm"] <= 0:
            print(f"{name}: dip not clear enough ({res['snr'] if res else 'n/a'}), skipped"); continue
        ad = m["pl_trandep"]
        if ad and ad > 0.05 and not 0.4 < res["depthPpm"] / (ad * 10_000) < 2.5:     # disagrees with the archive's depth: our fold is smeared or mistimed, so do not show it
            print(f"{name}: measured {res['depthPpm']} ppm vs the archive's {ad}%, skipped"); continue
        out[name] = {"host": m["hostname"], "mission": mission, "files": len(ts), "periodDays": period, "durationHours": dur_h,
                     "archiveDepthPct": m["pl_trandep"], "radiusEarth": m["pl_rade"], **res}
        print(f"{name}: {mission} x{len(ts)} files, {res['transits']} transits, depth {res['depthPpm']} ppm, SNR {res['snr']}")
    return out


if __name__ == "__main__":
    args = sys.argv[1:]
    cache = Path.home() / ".cache" / "chronos-lightcurves"
    if args[:1] == ["--cache"]:
        cache, args = Path(args[1]), args[2:]
    cache.mkdir(parents=True, exist_ok=True)
    names = args or PLANETS
    curves = build(names, cache)
    if not args:
        OUT.write_text(json.dumps({"source": "Kepler and TESS light curves from MAST (STScI); orbits from the NASA Exoplanet Archive.", "built": date.today().isoformat(), "minSnr": MIN_SNR, "curves": curves},
                                  ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        print(f"{len(curves)} of {len(names)} planets written to {OUT} ({OUT.stat().st_size} bytes)")
