"""
Seeding must respect real foreign-key constraints (checkpoints reference nodes).
SQLite doesn't enforce FKs by default — the rest of the suite runs against
SQLite for speed, which is exactly how a real ordering bug against Postgres
went undetected before. This file turns FK enforcement on explicitly so the
same class of bug can't slip back in without a live Postgres.
"""
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker


def _fk_enforced_session(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'fk.db'}")
    event.listen(engine, "connect", lambda conn, _: conn.execute("PRAGMA foreign_keys=ON"))
    from models import Base
    Base.metadata.create_all(engine)
    return sessionmaker(bind=engine)()


def test_seed_registry_respects_foreign_keys(app_module, tmp_path):
    from database import seed_registry
    from models import EpochCheckpoint, UniversalNode
    from seed import EPOCH_CHECKPOINTS, SOLAR_SYSTEM_NODES

    db = _fk_enforced_session(tmp_path)
    seed_registry(db)  # must not raise IntegrityError
    assert db.query(UniversalNode).count() == len(SOLAR_SYSTEM_NODES)
    assert db.query(EpochCheckpoint).count() == len(EPOCH_CHECKPOINTS)
    for cp in db.query(EpochCheckpoint).all():
        assert db.get(UniversalNode, cp.node_id) is not None
    db.close()


def test_pyramid_checkpoint_references_thuban_not_polaris(app_module, tmp_path):
    # The seed data previously (incorrectly) pointed this checkpoint at Polaris;
    # the real pole star of 2560 BC was Thuban. Pin it so it can't regress.
    from database import seed_registry
    from models import EpochCheckpoint

    db = _fk_enforced_session(tmp_path)
    seed_registry(db)
    checkpoint = db.get(EpochCheckpoint, "PYRAMID_ALIGN_01")
    assert checkpoint.node_id == "THUBAN"
    db.close()
