"""
CHRONICLE — the public edition of the engine: live, read-only, no accounts, no keys, nothing personal.

Run it with `uvicorn chronicle_main:app`. It collects the public feeds into its own database (SQLite unless DATABASE_URL is set) and serves the
open science API in open_api.py.
"""
import logging
import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s", datefmt="%H:%M:%S")

import catalogue  # noqa: E402
import open_api  # noqa: E402
from database import init_db, wait_for_db  # noqa: E402
from service import RateLimitMiddleware, SecurityHeadersMiddleware, _db_ping, require_api_key, start_workers, stop_workers, warm  # noqa: E402

WORKERS = [
    ("workers.telemetry_sync", "ISS"),
    ("workers.usgs_sync", "USGS"),
    ("workers.emsc_sync", "EMSC"),
    ("workers.space_weather_sync", "SPACEWX"),
    ("workers.hazards_sync", "HAZARDS"),
    ("workers.weather_sync", "WEATHER"),
    ("workers.firms_sync", "FIRMS"),
    ("workers.nasa_sync", "NASA"),
    ("workers.chronicle_sealer", "CHRONICLE"),
    ("workers.sky_scanner", "SKY"),
    ("workers.sdr_predictor", "SDR"),
    ("workers.orbital_catalog", "ORBITAL"),
]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    wait_for_db()
    init_db()
    start_workers(WORKERS)
    warm(catalogue._index)
    yield
    stop_workers()


app = FastAPI(title="Chronicle", description="Live, read-only data on the sky and the Earth, with its sources.", version="1.0.0", lifespan=lifespan)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RateLimitMiddleware)
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()],
                   allow_credentials=False, allow_methods=["GET"], allow_headers=["Content-Type"])
app.include_router(open_api.router)
app.dependency_overrides[require_api_key] = lambda: "open"  # everything mounted here is public and only reads


@app.get("/api/health")
async def health() -> dict:
    database = await run_in_threadpool(_db_ping)
    return {"status": "healthy" if database == "online" else "degraded", "components": {"core_engine": "online", "database": database}}
