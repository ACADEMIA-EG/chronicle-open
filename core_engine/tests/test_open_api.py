"""Every route is public, only reads, and answers on an empty database."""
import pytest


def test_only_reads(app_module):
    assert {m for r in app_module.app.routes for m in (getattr(r, "methods", None) or set())} <= {"GET", "HEAD"}


@pytest.mark.parametrize("path", ["/api/health", "/api/nodes", "/api/telemetry/stats", "/api/telemetry/seismic", "/api/hazards", "/api/knowledge",
                                  "/api/baseline", "/api/epoch/sky?year=-2560", "/api/sdr/passes", "/api/open-data?kind=quakes", "/api/open-data?kind=flares&format=json"])
def test_answers_on_an_empty_database(client, path):
    assert client.get(path).status_code == 200


def test_bad_input_is_refused(client):
    for path in ("/api/open-data?kind=people", "/api/open-data?format=exe", "/api/epoch/sky?year=99999", "/api/ask?q=" + "x" * 300):
        assert client.get(path).status_code == 422, path
