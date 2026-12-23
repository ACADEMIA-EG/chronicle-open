"""
CHRONICLE — Database engine & session factory.

- DATABASE_URL unset      → local SQLite file (dev only).
- DATABASE_URL set        → that database, with retries. Never silently falls
                            back to SQLite: container SQLite is wiped on every
                            redeploy, so a quiet fallback means silent data loss.
"""
import logging
import os
import time

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker

import dbsleep

log = logging.getLogger("chronos.db")

_DEFAULT_SQLITE = f"sqlite:///{os.path.join(os.path.dirname(__file__), 'chronos_oracle.db')}"


def _normalize_url(url: str) -> str:
    # Railway injects 'postgres://' or 'postgresql://'; SQLAlchemy 2.x wants an explicit driver.
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg2://" + url[len(prefix):]
    return url


STATEMENT_TIMEOUT_MS = 25_000
PG_CONNECT_ARGS = {"connect_timeout": 5, "keepalives": 1, "keepalives_idle": 30, "keepalives_interval": 10,
                   "keepalives_count": 3, "tcp_user_timeout": 15_000}


def _build_engine(url: str) -> Engine:
    if url.startswith("sqlite"):
        return create_engine(url, connect_args={"check_same_thread": False})
    # Neon (and any cloud Postgres) can silently drop an idle connection; without these settings a worker blocks on
    # the dead socket until the kernel gives up (~15 min), holds its pool slot, and the whole API times out.
    # Keepalives + TCP_USER_TIMEOUT make a dead peer fail in ~15 s; statement_timeout bounds any single query.
    eng = create_engine(
        url, pool_pre_ping=True, pool_recycle=300, pool_timeout=10, pool_size=10, max_overflow=10,
        connect_args=PG_CONNECT_ARGS,
    )

    @event.listens_for(eng, "connect")
    def _bound_queries(dbapi_conn, _record):  # SET (not the `options` startup parameter): works behind pgbouncer too
        cur = dbapi_conn.cursor()
        cur.execute(f"SET statement_timeout = {STATEMENT_TIMEOUT_MS}")
        cur.close()
        dbapi_conn.commit()

    return eng


_raw_url = os.getenv("DATABASE_URL")
if not _raw_url:
    log.warning("DATABASE_URL not set. Using local SQLite (dev only).")
DATABASE_URL = _normalize_url(_raw_url) if _raw_url else _DEFAULT_SQLITE

engine = _build_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
event.listen(SessionLocal, "after_commit", dbsleep.committed)
event.listen(engine, "after_cursor_execute", dbsleep.worked)
event.listen(engine, "handle_error", dbsleep.failed)


def wait_for_db(attempts: int = 10, delay: float = 2.0) -> None:
    """Block until the database answers, or raise. Railway Postgres can lag app boot."""
    for i in range(1, attempts + 1):
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            log.info("Database reachable (%s).", engine.dialect.name)
            return
        except Exception as e:
            if i == attempts:
                raise RuntimeError(f"Database unreachable after {attempts} attempts: {type(e).__name__}") from e
            log.warning("Database not ready (attempt %d/%d): %s", i, attempts, type(e).__name__)
            time.sleep(delay)


# Columns added after the first production deploy. create_all() never alters
# existing tables, so add them idempotently here.
_ADDED_COLUMNS: dict[str, dict[str, str]] = {
    "universal_nodes": {"pos_x_au": "FLOAT", "pos_y_au": "FLOAT", "pos_z_au": "FLOAT",
                        "pm_ra_mas_yr": "FLOAT", "pm_dec_mas_yr": "FLOAT"},
    "telemetry_events": {"chronicle_height": "INTEGER", "event_subtype": "VARCHAR(48)"},
    "push_subscriptions": {"notices": "BOOLEAN DEFAULT TRUE", "anomalies": "BOOLEAN DEFAULT TRUE", "home_lat": "FLOAT", "home_lon": "FLOAT",
                           "home_radius_km": "FLOAT", "home_kinds": "VARCHAR(64)"},
    "sdr_passes": {"aos_doppler_hz": "FLOAT"},
    "chronicle_blocks": {"version": "INTEGER NOT NULL DEFAULT 1", "archived": "BOOLEAN NOT NULL DEFAULT FALSE"},
}


def _migrate() -> None:
    insp = inspect(engine)
    with engine.begin() as conn:
        for table, cols in _ADDED_COLUMNS.items():
            if not insp.has_table(table):
                continue
            existing = {c["name"] for c in insp.get_columns(table)}
            for name, ddl in cols.items():
                if name not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))
                    log.info("Migrated: added %s.%s", table, name)


def seed_registry(db) -> None:
    """Insert the baseline nodes and epoch checkpoints into an empty registry.

    Nodes are flushed before checkpoints so FK-referencing checkpoints (e.g. the
    pyramid alignment -> THUBAN) see their target row. Postgres enforces this;
    SQLite does not by default, which let this ordering bug slip past tests
    until it was caught against a real Postgres instance — see tests/test_seed.py.
    """
    from models import EpochCheckpoint, UniversalNode
    from seed import EPOCH_CHECKPOINTS, SOLAR_SYSTEM_NODES

    for node in SOLAR_SYSTEM_NODES:
        db.add(UniversalNode(**{"epoch": "epoch_iv", **node}))
    db.flush()
    for cp in EPOCH_CHECKPOINTS:
        db.add(EpochCheckpoint(**cp))
    db.commit()


def init_db() -> None:
    """Create tables, apply additive migrations, seed baseline nodes if empty."""
    from models import Base, UniversalNode

    Base.metadata.create_all(bind=engine)
    _migrate()

    db = SessionLocal()
    try:
        if db.query(UniversalNode).count() == 0:
            log.info("Registry empty — seeding baseline nodes.")
            seed_registry(db)
    finally:
        db.close()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
