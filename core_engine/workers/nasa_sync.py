#!/usr/bin/env python3
"""
Chronicle — NASA Horizons API Pipeline
Heliocentric ecliptic positions (AU) for planetary nodes.
"""

import logging
import os
import re
import sys
import time
import uuid
from datetime import datetime, timedelta, timezone

import httpx

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from database import SessionLocal
from models import TelemetryEvent, UniversalNode

log = logging.getLogger("chronos.worker.nasa")

INTERVAL_SECONDS = 6 * 3600
HORIZONS_URL = "https://ssd.jpl.nasa.gov/api/horizons.api"
# (Horizons target id, node_id)
TARGETS = [
    ("199", "MERCURY"), ("299", "VENUS"), ("399", "EARTH"), ("499", "MARS"),
    ("599", "JUPITER"), ("699", "SATURN"), ("799", "URANUS"), ("899", "NEPTUNE"),
]
_NUM = r"([-+]?\d+(?:\.\d+)?(?:[Ee][-+]?\d+)?)"
_XYZ = re.compile(rf"X\s*=\s*{_NUM}\s+Y\s*=\s*{_NUM}\s+Z\s*=\s*{_NUM}")


def parse_vectors(result: str) -> tuple[float, float, float] | None:
    """Extract the first X/Y/Z triple from the $$SOE…$$EOE ephemeris block."""
    start, end = result.find("$$SOE"), result.find("$$EOE")
    block = result[start:end] if start != -1 and end != -1 else result
    m = _XYZ.search(block)
    return (float(m[1]), float(m[2]), float(m[3])) if m else None


def fetch_position(target_id: str) -> tuple[float, float, float]:
    now = datetime.now(timezone.utc)
    params = {
        "format": "json",
        "COMMAND": f"'{target_id}'",
        "OBJ_DATA": "'NO'",
        "MAKE_EPHEM": "'YES'",
        "EPHEM_TYPE": "'VECTORS'",
        "CENTER": "'500@10'",           # Sun body centre
        "REF_PLANE": "'ECLIPTIC'",
        "OUT_UNITS": "'AU-D'",
        "VEC_TABLE": "'1'",
        "START_TIME": f"'{now:%Y-%m-%d %H:%M}'",
        "STOP_TIME": f"'{now + timedelta(hours=1):%Y-%m-%d %H:%M}'",
        "STEP_SIZE": "'1 h'",
    }
    response = httpx.get(HORIZONS_URL, params=params, timeout=20.0)
    response.raise_for_status()
    xyz = parse_vectors(response.json().get("result", ""))
    if xyz is None:
        raise ValueError(f"No vectors in Horizons response for {target_id}")
    return xyz


def sync_once() -> None:
    """Refresh all planet positions. Raises if every target failed."""
    failures = 0
    for target_id, node_id in TARGETS:
        try:
            x, y, z = fetch_position(target_id)
        except Exception as e:
            failures += 1
            log.warning("Horizons %s failed: %s", node_id, type(e).__name__)
            continue
        db = SessionLocal()
        try:
            node = db.get(UniversalNode, node_id)
            if node:
                node.pos_x_au, node.pos_y_au, node.pos_z_au = x, y, z
                db.add(TelemetryEvent(
                    event_id=str(uuid.uuid4()), node_id=node_id, timestamp=datetime.now(timezone.utc),
                    event_type="HORIZONS_SYNC", raw_value=(x * x + y * y + z * z) ** 0.5, unit="AU",
                    data_source="NASA_HORIZONS",
                ))
                db.commit()
        finally:
            db.close()
        time.sleep(1)  # be polite to JPL
    if failures == len(TARGETS):
        raise RuntimeError("All Horizons targets failed")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    while True:
        try:
            sync_once()
        except Exception as e:
            log.warning("NASA sync failed: %s", e)
        time.sleep(INTERVAL_SECONDS)
