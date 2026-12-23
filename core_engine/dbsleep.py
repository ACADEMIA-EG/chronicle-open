"""
CHRONICLE — lets a pay-by-the-hour database sleep.

Neon's free plan bills the time the database is awake and suspends it only after 5 idle minutes. The workers used to write every few
seconds, so it never slept, spent its month's allowance in about 17 days and took the site down (2026-12-20). With a window set
(DB_WINDOW_MINUTES, default 30 on Neon, 0 = off elsewhere):

- routine writes are gathered and done together, once per window (`due` / `done`, `align`);
- anything somebody is waiting for goes straight to the database: a quake or blast that would alert a device, a big quake, a strong flare,
  a queued study, anything a signed-in person does;
- what the browser polls is answered from memory until something is committed (`cached_read`), and so is the health check.

With the window off every function is a pass-through and the app behaves as it always did.
"""
import copy
import functools
import logging
import math
import os
import threading
import time
from collections import OrderedDict

from fastapi.encoders import jsonable_encoder
from sqlalchemy.exc import OperationalError, TimeoutError as PoolTimeout

import seismic

log = logging.getLogger("chronos.dbsleep")

ALWAYS_MAG = 6.0  # recorded at once whether or not anyone subscribed
_EARLY_S = 120.0  # a worker that would be ready just after a window opens is not made to wait for the next one
_MAX_ENTRIES = 400
_DOWN_S = 15.0

_lock = threading.RLock()
_slots: dict[str, int] = {}  # job -> the window it last ran in
_woken: set[str] = set()
_cache: "OrderedDict[tuple, tuple[int, float, object]]" = OrderedDict()
_generation = 0
_last_ok = 0.0  # monotonic time of the last statement that worked
_last_fail = 0.0
_interest: dict | None = None  # who would be alerted about what; None = not known yet


def window_seconds() -> float:
    raw = os.getenv("DB_WINDOW_MINUTES", "").strip()
    if raw:
        try:
            return max(0.0, float(raw)) * 60
        except ValueError:
            log.error("DB_WINDOW_MINUTES is not a number; using the default")
    return 1800.0 if ".neon.tech" in os.getenv("DATABASE_URL", "") else 0.0


def enabled() -> bool:
    return window_seconds() > 0


# ─── When routine work may use the database ────────────────────────────────
def _slot(now: float | None = None) -> int:
    return int((time.time() if now is None else now) // window_seconds())


def due(job: str) -> bool:
    """True when `job` has not used the current window yet, or was woken. Always true with the window off."""
    if not enabled():
        return True
    with _lock:
        return job in _woken or _slots.get(job) != _slot()


def done(job: str) -> None:
    if enabled():
        with _lock:
            _slots[job] = _slot()
            _woken.discard(job)


def wake(job: str) -> None:
    with _lock:
        _woken.add(job)


def align(delay: float, now: float | None = None) -> float:
    """Stretch a worker's pause so it next runs just after a window opens, together with the others."""
    w = window_seconds()
    if w <= 0:
        return delay
    now = time.time() if now is None else now
    return max(1.0, math.ceil((now + delay - _EARLY_S) / w) * w - now)


# ─── What cannot wait ──────────────────────────────────────────────────────
def refresh_interest(db) -> None:
    """Remember which quakes would alert somebody, so the feeds can be judged without the database."""
    global _interest
    if not enabled():
        return
    import home_alerts
    from models import PushSubscription
    subs = db.query(PushSubscription).all()
    _interest = {"min_mag": min((s.min_magnitude for s in subs if s.min_magnitude is not None), default=None),
                 "anomalies": any(s.anomalies is not False for s in subs), "spots": home_alerts.spots(db, "quake")}


def forget_interest() -> None:
    """A device changed its settings: treat everything as wanted until the next refresh."""
    global _interest
    _interest = None


def quake_cannot_wait(mag: float | None, kind: str | None, lat: float | None, lon: float | None) -> bool:
    if _interest is None or (mag or 0) >= ALWAYS_MAG:
        return True
    if seismic.is_anomaly(kind) and _interest["anomalies"]:
        return True
    if _interest["min_mag"] is not None and (mag or 0) >= _interest["min_mag"]:
        return True
    if lat is None or lon is None:
        return False
    import home_alerts
    return home_alerts.within_any(lat, lon, _interest["spots"])


# ─── Answers kept in memory ────────────────────────────────────────────────
def _down() -> bool:
    """The database failed within the last seconds and has not answered since."""
    return _last_fail > _last_ok and time.monotonic() - _last_fail < _DOWN_S


def _fresh(key: tuple):
    hit = _cache.get(key)
    if hit and _down():
        return hit  # an older answer now beats making everyone wait for a database that is not there
    # Every window commits something, which clears the cache; the age limit only matters if the workers have stopped.
    if hit and hit[0] == _generation and time.monotonic() - hit[1] < window_seconds() * 1.5:
        _cache.move_to_end(key)
        return hit
    return None


def remember(key: tuple, build):
    """`build()` once, then its answer from memory until something is committed."""
    if not enabled():
        return build()
    with _lock:
        hit = _fresh(key)
        generation = _generation
    if hit:
        return copy.deepcopy(hit[2])
    try:
        value = build()
    except (OperationalError, PoolTimeout):
        with _lock:
            old = _cache.get(key)
        if old is None:
            raise
        log.warning("Database unavailable: answering %s from memory", key[0])
        return copy.deepcopy(old[2])
    with _lock:
        _cache[key] = (generation, time.monotonic(), value)
        _cache.move_to_end(key)
        while len(_cache) > _MAX_ENTRIES:
            _cache.popitem(last=False)
    return copy.deepcopy(value)


def cached_read(route):
    """For a read-only route: answer from memory while nothing has been committed. The route's `db` session is lazy, so an answer from
    memory never opens a connection."""
    @functools.wraps(route)
    def wrapper(*args, **kwargs):
        if not enabled():
            return route(*args, **kwargs)
        key = (route.__name__, *sorted((k, str(v)) for k, v in kwargs.items() if k not in ("db", "_")))
        return remember(key, lambda: jsonable_encoder(route(*args, **kwargs)))
    return wrapper


# ─── What the engine tells us ──────────────────────────────────────────────
def committed(*_args) -> None:
    global _generation
    with _lock:
        _generation += 1


def worked(*_args) -> None:
    global _last_ok
    _last_ok = time.monotonic()


def failed(ctx) -> None:
    global _last_fail
    if ctx.is_disconnect or type(ctx.original_exception).__name__ in ("OperationalError", "InterfaceError"):
        _last_fail = time.monotonic()


def known_healthy() -> bool:
    """The database answered recently and has not failed since: a health check need not wake it to ask again."""
    return enabled() and _last_ok > _last_fail and time.monotonic() - _last_ok < window_seconds() * 1.5


def reset() -> None:
    """Back to a freshly started process (tests)."""
    global _last_ok, _last_fail, _interest
    with _lock:
        _slots.clear()
        _woken.clear()
        _cache.clear()
        _last_ok = _last_fail = 0.0
        _interest = None
