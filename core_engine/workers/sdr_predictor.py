#!/usr/bin/env python3
"""Chronicle — refreshes SDR pass predictions (see sdr.py for the real logic)."""

import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import sdr
from database import SessionLocal

INTERVAL_SECONDS = 3 * 3600
FAILURE_BACKOFF_S = 900.0  # upstream (CelesTrak) throttles aggressive retries; wait 15 min after a full failure


def sync_once() -> int:
    db = SessionLocal()
    try:
        return sdr.refresh_predictions(db)
    finally:
        db.close()
