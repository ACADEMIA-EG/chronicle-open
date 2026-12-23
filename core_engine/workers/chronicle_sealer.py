#!/usr/bin/env python3
"""Chronicle — seals newly archived telemetry into the Chronicle ledger."""

import logging
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import chronicle
from database import SessionLocal

log = logging.getLogger("chronos.worker.chronicle")

INTERVAL_SECONDS = 600


def sync_once() -> int:
    db = SessionLocal()
    try:
        sealed = 0
        while (block := chronicle.seal(db)) is not None:
            sealed += block.event_count
            log.info("Sealed block %d (%d events)", block.height, block.event_count)
        days = int(os.getenv("CHRONICLE_ARCHIVE_DAYS", "0") or 0)
        if days >= 30:  # opt-in: trades re-derivable history for database space (see chronicle.py)
            n = chronicle.archive(db, days)
            if n:
                log.info("Archived %d block(s) older than %d days", n, days)
        return sealed
    finally:
        db.close()
