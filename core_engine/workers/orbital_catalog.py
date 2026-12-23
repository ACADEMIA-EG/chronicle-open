#!/usr/bin/env python3
"""Chronicle — keeps the orbital shell catalogue (public TLEs) fresh; see orbital.py."""

import logging
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import orbital

log = logging.getLogger("chronos.worker.orbital")

INTERVAL_SECONDS = 3600  # groups are cached for 6 h inside orbital.refresh(), so most passes cost nothing
FAILURE_BACKOFF_S = 300.0


def sync_once() -> int:
    n = orbital.refresh()
    log.info("Orbital catalogue: %d objects in %d groups", n, len(orbital._groups))
    return n
