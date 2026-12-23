#!/usr/bin/env python3
"""
Chronicle — Anisotropy & Light-Ray Mapping (Epoch IV sense).

Ingests the Gaia Science Alerts stream (real-time transient/variable-star
photometry from ESA's Gaia satellite — supernovae, cataclysmic variables,
microlensing events) and buckets each alert into one of 48 equal-area sky
sectors (astro.sector_of). Real astrophysics makes this genuinely anisotropic
(the Galactic plane and bulge produce far more transients than the Galactic
poles), which is exactly the signal this engine is built to surface: a sector
with alert density statistically inconsistent with the current all-sky rate is
flagged as a "glitch" to be described as a possible sector
change (new instrument pointing bias, real transient cluster, or survey
artifact — the Sovereign Logic Gate reports the anomaly, not a cause).
"""
import csv
import io
import logging
import os
import re
import sys
from datetime import datetime, timezone

import httpx

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import astro
from database import SessionLocal
from models import SkyAlert

log = logging.getLogger("chronos.worker.sky")

INTERVAL_SECONDS = 30 * 60
ALERTS_URL = "https://gsaweb.ast.cam.ac.uk/alerts/alerts.csv"
MAX_INGEST_PER_SYNC = 2000  # bound one sync's work; the feed is append-mostly so backlog drains over syncs


def _to_float(s: str) -> float | None:
    s = (s or "").strip()
    try:
        return float(s)
    except ValueError:
        return None


def parse_alerts_csv(text: str) -> list[dict]:
    """Gaia alerts.csv: Name, Date, RaDeg, DecDeg, AlertMag, HistoricMag, HistoricStdDev, Class, Published, Comment, TNSid."""
    reader = csv.reader(io.StringIO(text))
    header = next(reader, None)
    if not header or not header[0].lstrip("#").strip().lower().startswith("name"):
        raise ValueError("Unexpected Gaia alerts CSV header")
    out = []
    for row in reader:
        if len(row) < 8 or not row[0].strip():
            continue
        name = row[0].strip()
        if not re.match(r"^Gaia\d{2}[a-z]{2,4}$", name):
            continue
        try:
            when = datetime.strptime(row[1].strip(), "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        ra, dec = _to_float(row[2]), _to_float(row[3])
        if ra is None or dec is None:
            continue
        out.append({
            "alert_name": name, "alert_time": when, "ra": ra, "dec": dec,
            "alert_mag": _to_float(row[4]), "historic_mag": _to_float(row[5]),
            "alert_class": row[7].strip().strip('"') or None,
        })
    return out


def sync_once() -> int:
    """Ingest new Gaia alerts. Returns count of newly stored rows. Raises on transport failure."""
    response = httpx.get(ALERTS_URL, timeout=30.0)
    response.raise_for_status()
    parsed = parse_alerts_csv(response.text)

    db = SessionLocal()
    try:
        known = {a for (a,) in db.query(SkyAlert.alert_name)}
        new_rows = [a for a in parsed if a["alert_name"] not in known][:MAX_INGEST_PER_SYNC]
        for a in new_rows:
            delta = (a["alert_mag"] - a["historic_mag"]) if a["alert_mag"] is not None and a["historic_mag"] is not None else None
            db.add(SkyAlert(
                alert_name=a["alert_name"], ra=a["ra"], dec=a["dec"], sector=astro.sector_of(a["ra"], a["dec"]),
                galactic_lat=astro.galactic_latitude(a["ra"], a["dec"]), alert_mag=a["alert_mag"],
                historic_mag=a["historic_mag"], delta_mag=delta, alert_class=a["alert_class"],
                alert_time=a["alert_time"],
            ))
        db.commit()
        if new_rows:
            log.info("Ingested %d new sky alerts (of %d in feed)", len(new_rows), len(parsed))
        return len(new_rows)
    finally:
        db.close()


# ─────────────────────────────────────────────
# Anisotropy analysis — equal-area sector density vs uniform-sky expectation
# ─────────────────────────────────────────────

def analyze_sectors(db, min_sample: int = 20) -> dict:
    """Bucket all ingested alerts into the 48 equal-area sectors and flag statistically
    over/under-dense ones (|z| >= 3) against a uniform-sky null. Real transient sources
    cluster on the Galactic plane, so genuine anisotropy is expected here — this reports
    the measured deviation, not a cause (Sovereign Logic Gate: report, don't interpret)."""
    from sqlalchemy import func as sa_func
    counts = dict(db.query(SkyAlert.sector, sa_func.count(SkyAlert.alert_name)).group_by(SkyAlert.sector).all())
    total = sum(counts.values())
    sectors = astro.all_sectors()
    n = len(sectors)
    if total < min_sample:
        return {"total_alerts": total, "sectors": [], "anomalous_sectors": [], "chi_square": None,
                "note": f"Fewer than {min_sample} alerts ingested — statistics not yet meaningful."}

    expected = total / n
    rows = []
    chi2 = 0.0
    for sid in sectors:
        c = counts.get(sid, 0)
        z = (c - expected) / (expected ** 0.5) if expected > 0 else 0.0
        chi2 += ((c - expected) ** 2) / expected if expected > 0 else 0.0
        b = astro.sector_bounds(sid)
        rows.append({"sector": sid, "count": c, "expected": round(expected, 1), "z_score": round(z, 2),
                     "dec_min": round(b["dec_min"], 1), "dec_max": round(b["dec_max"], 1),
                     "ra_min": round(b["ra_min"], 1), "ra_max": round(b["ra_max"], 1)})
    rows.sort(key=lambda r: -abs(r["z_score"]))
    anomalous = [r["sector"] for r in rows if abs(r["z_score"]) >= 3.0]
    return {"total_alerts": total, "sectors": rows, "anomalous_sectors": anomalous,
            "chi_square": round(chi2, 1), "degrees_of_freedom": n - 1, "note": None}
