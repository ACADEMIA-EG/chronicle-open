"""CHRONICLE — what every edition of the engine needs around its routes: the key, rate limits, security headers, workers, the database ping."""
import hashlib
import importlib
import logging
import os
import secrets
import threading
import time as _time
from collections import defaultdict
from collections.abc import Callable

import httpx
from fastapi import HTTPException, Request, Security
from fastapi.responses import JSONResponse
from fastapi.security.api_key import APIKeyHeader
from sqlalchemy import text
from starlette.middleware.base import BaseHTTPMiddleware

import dbsleep
from database import SessionLocal

log = logging.getLogger("chronos")

_API_KEY_HEADER = APIKeyHeader(name="X-API-Key", auto_error=False)


def _hash_key(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


async def require_api_key(api_key: str = Security(_API_KEY_HEADER)) -> str:
    expected_raw = os.getenv("CHRONOS_API_KEY", "")
    if not api_key or not secrets.compare_digest(_hash_key(api_key), _hash_key(expected_raw)):
        raise HTTPException(status_code=401, detail="Unauthorized.")
    return api_key


_LIMITS: dict[str, tuple[int, float]] = {
    "default": (120, 60.0),  # data endpoints (UI polls ~30/min per tab)
    "agent":   (10,  60.0),  # anything that costs money per call
    "health":  (120, 60.0),
}


_rate_store: dict[str, list[float]] = defaultdict(list)

_rate_lock = threading.Lock()

_RATE_STORE_MAX_KEYS = 50_000


def _check_rate(client: str, bucket: str) -> bool:
    limit, window = _LIMITS.get(bucket, _LIMITS["default"])
    now = _time.monotonic()
    key = f"{client}:{bucket}"
    with _rate_lock:
        if len(_rate_store) > _RATE_STORE_MAX_KEYS:  # bound memory under IP churn
            for k in [k for k, v in _rate_store.items() if not v or now - v[-1] > 60.0]:
                del _rate_store[k]
        ts = [t for t in _rate_store[key] if now - t < window]
        if len(ts) >= limit:
            _rate_store[key] = ts
            return False
        ts.append(now)
        _rate_store[key] = ts
    return True


def _client_id(request: Request) -> str:
    # The UI server proxies browsers and forwards their IP. uvicorn's
    # --proxy-headers only trusts the first hop, so read the original client here.
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


costs_money: Callable[[str, str], bool] = lambda method, path: False  # an edition with paid routes sets this; they get the tight "agent" limit


class RateLimitMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        path = request.scope["path"]  # the routed path; request.url is rebuilt from the Host header, which a client controls
        if costs_money(request.method, path):
            bucket = "agent"
        elif path in ("/api/health", "/"):
            bucket = "health"
        else:
            bucket = "default"
        if not _check_rate(_client_id(request), bucket):
            return JSONResponse(status_code=429, content={"detail": "Rate limit exceeded. Slow down."},
                                headers={"Retry-After": "60"})
        return await call_next(request)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
        response.headers["Cache-Control"] = "no-store"
        return response


_http_client: httpx.AsyncClient | None = None


def get_http_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(timeout=30.0)
    return _http_client


async def close_http_client() -> None:
    if _http_client is not None:
        await _http_client.aclose()


def start_workers(workers: list[tuple[str, str]]) -> None:
    """One daemon thread per (module, label), unless CHRONOS_WORKERS=off."""
    if not workers_enabled():
        log.info("Background workers disabled (CHRONOS_WORKERS=off)")
        return
    _stop_workers.clear()
    for module_name, label in workers:
        threading.Thread(target=_run_worker, args=(module_name, label), daemon=True, name=f"worker-{label}").start()
        log.info("Started %s sync worker", label)


def warm(*loaders: Callable[[], object]) -> None:
    """Load the big tables in the background at start, so the first person to ask does not wait for them."""
    def run() -> None:
        for load in loaders:
            try:
                load()
            except Exception as e:
                log.warning("Warm-up failed: %s: %s", type(e).__name__, str(e)[:120])
    threading.Thread(target=run, daemon=True, name="warm-up").start()


def stop_workers() -> None:
    _stop_workers.set()


_SELF_PACED = {"workers.telemetry_sync", "workers.usgs_sync", "workers.emsc_sync", "workers.space_weather_sync", "workers.task_runner"}

_stop_workers = threading.Event()


def _run_worker(module_name: str, label: str) -> None:
    wlog = logging.getLogger(f"chronos.worker.{label.lower()}")
    try:
        mod = importlib.import_module(module_name)
    except Exception:
        wlog.exception("Worker import failed")
        return
    base = float(getattr(mod, "FAILURE_BACKOFF_S", 10.0))
    backoff = base
    while not _stop_workers.is_set():
        try:
            mod.sync_once()
            backoff = base
            # a worker may escalate to a faster rate when a threshold is crossed (see cadence.py)
            pause = mod.next_interval() if hasattr(mod, "next_interval") else mod.INTERVAL_SECONDS
            # these decide for themselves whether a round needs the database; everyone else works when the window opens
            _stop_workers.wait(pause if module_name in _SELF_PACED else dbsleep.align(pause))
        except Exception as e:
            wlog.warning("sync failed: %s: %s — retrying in %.0fs", type(e).__name__, str(e)[:160], backoff)
            _stop_workers.wait(backoff)
            backoff = min(backoff * 2, 600.0)


def workers_enabled() -> bool:
    # Default on. Set CHRONOS_WORKERS=off to disable (e.g. tests, or a dedicated worker service).
    return os.getenv("CHRONOS_WORKERS", "on").lower() not in ("off", "0", "false")


def _db_ping() -> str:
    """One quick query on its own short-lived session (the connection is back in the pool before any network probe starts)."""
    if dbsleep.known_healthy():  # asking every few minutes would keep a sleeping database awake
        return "online"
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        return "online"
    except Exception as e:
        log.warning("Health check DB error: %s", type(e).__name__)
        return "offline"
    finally:
        db.close()
