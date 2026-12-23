import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture(scope="session")
def app_module(tmp_path_factory):
    os.environ.update({"CHRONOS_WORKERS": "off", "DATABASE_URL": f"sqlite:///{tmp_path_factory.mktemp('db') / 'test.db'}"})
    for var in ("VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "FIRMS_MAP_KEY"):
        os.environ[var] = ""  # blank, not unset, so a local .env cannot fill them in
    import chronicle_main
    from database import init_db
    init_db()
    return chronicle_main


@pytest.fixture()
def client(app_module):
    from fastapi.testclient import TestClient

    import service
    service._rate_store.clear()
    with TestClient(app_module.app) as c:
        yield c


@pytest.fixture()
def auth():
    return {}  # every route here is public


@pytest.fixture(autouse=True)
def _breakers_off(monkeypatch):
    """The "this service just failed" switches are process-wide state; every test starts with them off."""
    import sdr
    import weather
    monkeypatch.setattr(sdr, "_CELESTRAK_DOWN_UNTIL", 0.0)
    monkeypatch.setattr(weather, "_primary_down_until", 0.0)
