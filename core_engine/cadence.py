"""
CHRONICLE — heartbeat vs capture cadence.

Workers poll slowly while everything is nominal (the "heartbeat") and switch to a fast rate when a threshold is crossed
(a damaging quake or any blast just landed, the ISS is in a radio pass or burning its engines). Escalation is time-boxed:
it lapses by itself, so a quiet world always returns to the cheap rate.
"""
import logging
import threading
import time

log = logging.getLogger("chronos.cadence")

ESCALATE_FOR_S = 15 * 60

_lock = threading.Lock()
_until: dict[str, float] = {}


def escalate(channel: str, reason: str, seconds: float = ESCALATE_FOR_S) -> None:
    """Switch `channel` ("seismic", "iss") to its fast rate for `seconds` (extends an escalation already running)."""
    with _lock:
        was = _until.get(channel, 0.0) > time.monotonic()
        _until[channel] = max(_until.get(channel, 0.0), time.monotonic() + seconds)
    if not was:
        log.info("Escalating %s capture: %s", channel, reason)


def active(channel: str) -> bool:
    with _lock:
        return _until.get(channel, 0.0) > time.monotonic()


def interval(channel: str, nominal: float, fast: float) -> float:
    return fast if active(channel) else nominal


def reset() -> None:
    with _lock:
        _until.clear()
