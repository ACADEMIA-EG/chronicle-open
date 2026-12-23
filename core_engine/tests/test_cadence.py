"""Heartbeat vs capture: workers speed up when a threshold is crossed and fall back by themselves."""
import time
from datetime import datetime, timedelta, timezone

import pytest

import cadence


@pytest.fixture(autouse=True)
def _clean():
    cadence.reset()
    yield
    cadence.reset()


def test_escalation_is_time_boxed():
    assert cadence.interval("seismic", 60, 20) == 60
    cadence.escalate("seismic", "test", seconds=0.2)
    assert cadence.active("seismic") and cadence.interval("seismic", 60, 20) == 20
    assert cadence.interval("iss", 30, 5) == 30  # other channels are unaffected
    time.sleep(0.25)
    assert cadence.interval("seismic", 60, 20) == 60  # lapses on its own


class _Resp:
    status_code = 200

    def __init__(self, p):
        self._p = p

    def json(self):
        return self._p

    def raise_for_status(self):
        pass


def test_usgs_blast_escalates_but_a_small_quake_does_not(app_module, monkeypatch):
    import push
    from workers import usgs_sync
    monkeypatch.setattr(push, "notify_quakes", lambda db, q: None)

    def feed(*features):
        return lambda *a, **k: _Resp({"features": list(features)})

    def f(i, mag, kind):
        return {"id": f"cad-{i}", "properties": {"mag": mag, "place": "x", "type": kind, "time": int((time.time() - 5) * 1000)},
                "geometry": {"coordinates": [100.0 + i * 5, 10.0, 5.0]}}
    usgs_sync._state.update(last_ok=None, etag={})
    monkeypatch.setattr(usgs_sync.httpx, "get", feed(f(1, 3.0, "earthquake")))
    usgs_sync.sync_once()
    assert usgs_sync.next_interval() == usgs_sync.INTERVAL_SECONDS
    monkeypatch.setattr(usgs_sync.httpx, "get", feed(f(2, 1.2, "explosion")))
    usgs_sync.sync_once()
    assert usgs_sync.next_interval() == usgs_sync.FAST_INTERVAL_SECONDS


def test_iss_speeds_up_inside_a_pass_window_and_on_an_altitude_jump(app_module, monkeypatch):
    from database import SessionLocal
    from models import SdrPass, UniversalNode
    from workers import telemetry_sync
    db = SessionLocal()
    iss = db.get(UniversalNode, "ISS")
    iss.altitude_km = 420.0
    db.commit()
    now = datetime.now(timezone.utc)
    ping = {"altitude": 420.1, "latitude": 1.0, "longitude": 2.0, "velocity": 27600}
    monkeypatch.setattr(telemetry_sync.httpx, "get", lambda *a, **k: _Resp(ping))
    telemetry_sync.sync_once()
    assert telemetry_sync.next_interval() == telemetry_sync.INTERVAL_SECONDS

    ping["altitude"] = 421.5  # +1.4 km in one ping: a powered change, not orbital drift
    telemetry_sync.sync_once()
    assert telemetry_sync.next_interval() == telemetry_sync.FAST_INTERVAL_SECONDS

    cadence.reset()
    db.query(SdrPass).delete()
    db.add(SdrPass(pass_id="ISS:cad", node_id="ISS", beacon_freq_hz=145.8e6, aos=now - timedelta(minutes=2), tca=now, los=now + timedelta(minutes=6),
                   max_el_deg=40, tca_az_deg=90, tca_doppler_hz=0, ground_lat=0, ground_lon=0))
    db.commit()
    ping["altitude"] = 421.6
    telemetry_sync.sync_once()
    assert telemetry_sync.next_interval() == telemetry_sync.FAST_INTERVAL_SECONDS
    db.query(SdrPass).delete()
    db.commit()
    db.close()
