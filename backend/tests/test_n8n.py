"""Tests for Phase 5 n8n webhook forwarding, loop prevention, and approval notification."""
from __future__ import annotations

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from tests.test_agent import env  # noqa: F401


@pytest.fixture
def client(env):  # noqa: F811
    from app.main import app

    return TestClient(app)


def test_health_exposes_n8n_flag(client, monkeypatch):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["n8n"] is False

    monkeypatch.setenv("USE_N8N", "true")
    get_settings.cache_clear()
    try:
        r2 = client.get("/health")
        assert r2.status_code == 200
        assert r2.json()["n8n"] is True
    finally:
        get_settings.cache_clear()


def test_start_plan_forwards_to_n8n_and_skips_when_direct(client, monkeypatch):
    calls: list[tuple[str, dict]] = []

    class _FakeResponse:
        status_code = 200
        text = '{"thread_id": "n8n-123"}'

        def json(self):
            return {"thread_id": "n8n-123", "stream_url": "/api/plan/n8n-123/stream", "via": "n8n"}

    def fake_post(url: str, json=None, timeout=None):
        calls.append((url, json))
        return _FakeResponse()

    monkeypatch.setenv("USE_N8N", "true")
    monkeypatch.setenv("N8N_TRIP_WEBHOOK", "http://n8n.local:5678/webhook/musafir-trip")
    get_settings.cache_clear()
    monkeypatch.setattr("app.main.httpx.post", fake_post)
    try:
        r = client.post("/api/plan", json={"goal": "5 days Islamabad to Hunza, PKR 80,000", "user_id": "gohar"})
        assert r.status_code == 200, r.text
        assert r.json()["via"] == "n8n"
        assert calls == [("http://n8n.local:5678/webhook/musafir-trip", {"goal": "5 days Islamabad to Hunza, PKR 80,000", "user_id": "gohar", "sync": False})]

        # direct=true must bypass n8n so n8n's own call to /api/plan does not loop
        r_direct = client.post("/api/plan?direct=true", json={"goal": "5 days Islamabad to Hunza, PKR 80,000", "sync": True})
        assert r_direct.status_code == 200, r_direct.text
        assert "state" in r_direct.json()
        assert len(calls) == 1
    finally:
        get_settings.cache_clear()


def test_start_plan_returns_502_when_n8n_unreachable(client, monkeypatch):
    def failing_post(url: str, json=None, timeout=None):
        raise httpx.ConnectError("connection refused")

    monkeypatch.setenv("USE_N8N", "true")
    monkeypatch.setenv("N8N_TRIP_WEBHOOK", "http://n8n.local:5678/webhook/musafir-trip")
    get_settings.cache_clear()
    monkeypatch.setattr("app.main.httpx.post", failing_post)
    try:
        r = client.post("/api/plan", json={"goal": "5 days Islamabad to Hunza, PKR 80,000"})
        assert r.status_code == 502
        assert "n8n webhook unreachable" in r.json()["detail"]
    finally:
        get_settings.cache_clear()


def test_finalize_notifies_n8n_on_approval_and_ignores_errors(client, monkeypatch):
    posted: list[tuple[str, dict]] = []

    class _OkResp:
        status_code = 200

        def raise_for_status(self):
            return None

    def ok_post(url: str, json=None, timeout=None):
        posted.append((url, json))
        return _OkResp()

    monkeypatch.setenv("N8N_NOTIFY_WEBHOOK", "http://n8n.local:5678/webhook/musafir-notify")
    get_settings.cache_clear()
    monkeypatch.setattr("app.workflows.trip_graph.httpx.post", ok_post)
    try:
        tid = client.post("/api/plan", json={"goal": "5 days Islamabad to Hunza, PKR 90,000", "sync": True}).json()["thread_id"]
        assert posted == []  # must not notify before approval
        r = client.post(f"/api/plan/{tid}/approve", json={"action": "approve", "sync": True})
        assert r.status_code == 200
        assert r.json()["status"] == "approved"
        assert len(posted) == 1
        assert posted[0][0] == "http://n8n.local:5678/webhook/musafir-notify"
        assert posted[0][1]["thread_id"] == tid
        assert posted[0][1]["is_estimate"] is True
        trace = client.get(f"/api/plan/{tid}/trace").json()
        assert any(ev["type"] == "n8n_notify" and ev["data"].get("ok") is True for ev in trace)

        # failure in n8n notify must never block approval
        def fail_post(url: str, json=None, timeout=None):
            raise httpx.ReadTimeout("timed out")

        monkeypatch.setattr("app.workflows.trip_graph.httpx.post", fail_post)
        tid2 = client.post("/api/plan", json={"goal": "3 days Islamabad to Murree, PKR 50,000", "sync": True}).json()["thread_id"]
        r2 = client.post(f"/api/plan/{tid2}/approve", json={"action": "approve", "sync": True})
        assert r2.status_code == 200
        assert r2.json()["status"] == "approved"
        trace2 = client.get(f"/api/plan/{tid2}/trace").json()
        assert any(ev["type"] == "n8n_notify" and ev["data"].get("ok") is False for ev in trace2)
    finally:
        get_settings.cache_clear()
