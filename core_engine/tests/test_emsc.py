"""EMSC second quake source: recorded real feed sample (tests/data/emsc_sample.json), times shifted to 'now'."""
import copy
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

SAMPLE = json.loads((Path(__file__).parent / "data" / "emsc_sample.json").read_text())


class _Resp:
    status_code = 200

    def __init__(self, payload):
        self._p = payload

    def json(self):
        return self._p

    def raise_for_status(self):
        pass


def _feed(offsets_min):
    """The recorded events, each moved to `now - offset` minutes (keyed by region+evtype)."""
    now = datetime.now(timezone.utc)
    out = copy.deepcopy(SAMPLE)
    for f in out["features"]:
        p = f["properties"]
        key = (p["flynn_region"], p["evtype"])
        p["time"] = (now - timedelta(minutes=offsets_min[key])).isoformat().replace("+00:00", "Z")
        p["unid"] = f"T{abs(hash(key)) % 10**8}"
    return out


OFFSETS = {
    ("VALPARAISO, CHILE", "se"): 20, ("FRANCE", "ke"): 20, ("TARAPACA, CHILE", "ke"): 25,
    ("LA RIOJA, ARGENTINA", "ke"): 2,      # natural and fresh: held back so USGS can publish first
    ("PUERTO RICO", "ke"): 30,             # USGS already has this one
    ("SWEDEN", "si"): 180,                 # old: stored, never alerted
    ("SOUTHERN NORWAY", "sh"): 2,          # chemical explosion: immediate
}


def test_emsc_kinds_follow_the_catalogue(app_module):
    import seismic
    assert seismic.emsc_kind("ke") == "earthquake" and not seismic.is_anomaly(seismic.emsc_kind("se"))
    assert seismic.emsc_kind("sh") == "chemical explosion" and seismic.is_anomaly("chemical explosion")
    assert seismic.classify(seismic.emsc_kind("sh")) == "High-Energy_Kinetic_Pulse"
    assert seismic.emsc_kind("si") == "induced or triggered event" and seismic.is_anomaly(seismic.emsc_kind("si"))
    assert "human-triggered" in seismic.plain("induced or triggered event", 2.7)
    assert seismic.emsc_kind("uk") == "other event"
    assert seismic.emsc_kind("zz") == "emsc zz" and seismic.is_anomaly("emsc zz")  # unknown codes are kept, not guessed at


def test_same_event_window(app_module):
    import seismic
    t = datetime(2026, 1, 1, tzinfo=timezone.utc)
    assert seismic.same_event(t, 10, 10, t + timedelta(seconds=45), 10.5, 10.5)
    assert not seismic.same_event(t, 10, 10, t + timedelta(seconds=75), 10, 10)
    assert not seismic.same_event(t, 10, 10, t, 12, 10)  # ~222 km


def test_emsc_ingest_dedupe_hold_and_alerts(app_module, client, auth, monkeypatch):
    import push
    from database import SessionLocal
    from models import TelemetryEvent
    from workers import emsc_sync, usgs_sync

    feed = _feed(OFFSETS)
    pr = next(f for f in feed["features"] if f["properties"]["flynn_region"] == "PUERTO RICO")["properties"]
    when = datetime.fromisoformat(pr["time"].replace("Z", "+00:00"))
    db = SessionLocal()
    db.add(TelemetryEvent(event_id="usgs-pr-dup", node_id="EARTH", timestamp=when + timedelta(seconds=9), event_type="SEISMIC_EVENT",
                          magnitude=2.4, latitude=pr["lat"] + 0.2, longitude=pr["lon"], depth_km=10, data_source="USGS", sub_definition="PR"))
    db.commit()
    db.close()

    pushed = []
    monkeypatch.setattr(push, "notify_quakes", lambda db, quakes: pushed.extend(quakes))
    monkeypatch.setattr(emsc_sync.httpx, "get", lambda *a, **k: _Resp(feed))

    assert emsc_sync.sync_once() == 5  # 7 − held-back fresh natural − USGS duplicate
    assert emsc_sync.sync_once() == 0  # by id, and the held one is still held
    kinds = {p["place"]: p["kind"] for p in pushed}
    assert kinds == {"Valparaiso, Chile": "earthquake", "France": "earthquake", "Tarapaca, Chile": "earthquake", "Southern Norway": "chemical explosion"}

    ev = {e["place"] if "place" in e else e["id"]: e for e in client.get("/api/telemetry/seismic?anomalies=true&limit=100", headers=auth).json()["events"]}
    blast = next(e for e in ev.values() if e["id"].startswith("EMSC-") and e["kind"] == "chemical explosion")
    assert blast["classification"] == "High-Energy_Kinetic_Pulse" and blast["anomaly"] is True
    db = SessionLocal()
    assert {r.data_source for r in db.query(TelemetryEvent).filter(TelemetryEvent.event_id.like("EMSC-%"))} == {"EMSC"}

    # USGS reporting the Norwegian blast later is the same event: not stored twice.
    nb = next(f for f in feed["features"] if f["properties"]["flynn_region"] == "SOUTHERN NORWAY")["properties"]
    t = datetime.fromisoformat(nb["time"].replace("Z", "+00:00"))
    usgs_feature = {"id": "usgs-norway", "properties": {"mag": 2.6, "place": "Norway", "type": "explosion", "time": int(t.timestamp() * 1000) + 5000},
                    "geometry": {"coordinates": [nb["lon"] + 0.1, nb["lat"], 0.0]}}
    usgs_sync._state.update(last_ok=None, etag={})
    monkeypatch.setattr(usgs_sync.httpx, "get", lambda *a, **k: _Resp({"features": [usgs_feature]}))
    assert usgs_sync.sync_once() == 0
    assert db.query(TelemetryEvent).filter(TelemetryEvent.event_id == "usgs-norway").count() == 0
    db.close()
