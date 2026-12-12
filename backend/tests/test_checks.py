"""Input checks on every API route, preference value checks, and the sample-data seeder."""
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app.memory import sqlite_store
from app.memory.sqlite_store import clean_preference
from app.workflows import runner as runner_mod

from tests.test_agent import env  # noqa: F401  (offline agent fixture)

TODAY = date.today()


@pytest.fixture
def client(env):  # noqa: F811
    from app.main import app
    return TestClient(app)


# ---------------- POST /api/plan ----------------

@pytest.mark.parametrize("body, field", [
    ({"goal": "   "}, "goal"),
    ({"goal": "12345 678"}, "goal"),
    ({"goal": "x" * 2001}, "goal"),
    ({"goal": "Hunza trip", "user_id": "bad user!"}, "user_id"),
    ({"goal": "Hunza trip", "user_id": ""}, "user_id"),
    ({"goal": "Hunza trip", "constraints": {"days": 0}}, "days"),
    ({"goal": "Hunza trip", "constraints": {"days": 31}}, "days"),
    ({"goal": "Hunza trip", "constraints": {"budget_pkr": -5}}, "budget_pkr"),
    ({"goal": "Hunza trip", "constraints": {"budget_pkr": 50_000_000}}, "budget_pkr"),
    ({"goal": "Hunza trip", "constraints": {"travellers": 21}}, "travellers"),
    ({"goal": "Hunza trip", "constraints": {"stay_tier": "palace"}}, "stay_tier"),
    ({"goal": "Hunza trip", "constraints": {"transport_mode": "rocket"}}, "transport_mode"),
    ({"goal": "Hunza trip", "constraints": {"start_date": "2027-02-30"}}, "start_date"),
    ({"goal": "Hunza trip", "constraints": {"start_date": "12/01/2027"}}, "start_date"),
    ({"goal": "Hunza trip", "constraints": {"start_date": (TODAY - timedelta(days=1)).isoformat()}}, "start_date"),
    ({"goal": "Hunza trip", "constraints": {"start_date": (TODAY + timedelta(days=400)).isoformat()}}, "start_date"),
    ({"goal": "Hunza trip", "constraints": {"origin": "<script>"}}, "origin"),
    ({"goal": "Hunza trip", "constraints": {"destinations": ["Hunza"] * 7}}, "destinations"),
    ({"goal": "Hunza trip", "constraints": {"destinations": ["H"]}}, "destinations"),
    ({"goal": "Hunza trip", "constraints": {"preferences": ["x" * 31]}}, "preferences"),
    ({"goal": "Hunza trip", "constraints": {"closures": ["babusar"]}}, "closures"),  # not a form field
])
def test_plan_rejects_bad_input(client, body, field):
    r = client.post("/api/plan", json=body)
    assert r.status_code == 422, r.text
    assert field in r.json()["detail"]  # one readable sentence naming the field


def test_plan_accepts_and_cleans_form_fields(client):
    start = (TODAY + timedelta(days=10)).isoformat()
    r = client.post("/api/plan", json={
        "goal": "  Hunza trip  ", "user_id": "check.user", "sync": True,
        "constraints": {"origin": " Islamabad ", "destinations": ["Hunza", "hunza"], "days": 5,
                        "budget_pkr": 90000, "start_date": start, "preferences": ["Scenic", "scenic", " "]},
    })
    assert r.status_code == 200, r.text
    c = r.json()["state"]["constraints"]
    assert c["origin"] == "Islamabad"
    assert c["destinations"] == ["Hunza"]
    assert c["start_date"] == start
    assert c["preferences"] == ["scenic"]


# ---------------- other routes ----------------

def test_trip_routes_check_ids_and_bodies(client):
    tid = client.post("/api/plan", json={"goal": "5 days Islamabad to Hunza, PKR 90,000", "sync": True}).json()["thread_id"]
    assert client.get("/api/plan/bad id!").status_code in (404, 422)
    assert client.get("/api/plan/doesnotexist").status_code == 404
    assert client.post(f"/api/plan/{tid}/approve", json={"action": "maybe"}).status_code == 422
    assert client.post(f"/api/plan/{tid}/approve", json={"action": "reject", "feedback": "x" * 1001}).status_code == 422
    assert client.post(f"/api/plan/{tid}/clarify", json={"answer": "   "}).status_code == 422
    assert client.post(f"/api/plan/{tid}/replan", json={}).status_code == 422
    assert client.post(f"/api/plan/{tid}/replan", json={"days": 0}).status_code == 422
    assert client.post(f"/api/plan/{tid}/replan", json={"budget_pkr": -1}).status_code == 422
    assert client.post(f"/api/plan/{tid}/replan", json={"start_date": "2020-01-01"}).status_code == 422
    assert client.post(f"/api/plan/{tid}/replan", json={"road_closure": "drop table;"}).status_code == 422
    assert client.post(f"/api/plan/{tid}/replan", json={"road_closure": "babusar", "sync": True}).status_code == 200
    assert client.get("/api/trips", params={"user_id": "a b"}).status_code == 422
    assert client.delete("/api/trips/doesnotexist").status_code == 404
    assert client.get("/api/eval/results", params={"mode": "online"}).status_code == 422


def test_preference_routes_check_keys_and_values(client):
    put = lambda prefs: client.put("/api/memory/preferences", json={"user_id": "p", "preferences": prefs})  # noqa: E731
    assert put({}).status_code == 422
    assert put({"password": "x"}).status_code == 422
    assert put({"stay_tier": "palace"}).status_code == 422
    assert put({"travellers": 0}).status_code == 422
    assert put({"travellers": 2.5}).status_code == 422
    assert put({"max_drive_hours": 30}).status_code == 422
    assert put({"home_city": "12345"}).status_code == 422
    assert put({"interests": []}).status_code == 422
    r = put({"home_city": " Lahore ", "stay_tier": "Comfort", "interests": "Food, scenic, food", "travellers": 3})
    assert r.status_code == 200, r.text
    saved = {p["key"]: p["value"] for p in r.json()["preferences"]}
    assert saved == {"home_city": "Lahore", "stay_tier": "comfort", "interests": ["food", "scenic"], "travellers": 3}
    assert client.delete("/api/memory/preferences", params={"user_id": "p", "key": "ssn"}).status_code == 422
    assert client.delete("/api/memory/preferences", params={"user_id": "p", "key": "travellers"}).json()["deleted"] == 1


@pytest.mark.parametrize("key, value", [
    ("home_city", 5), ("transport_mode", "rocket"), ("travellers", True), ("max_drive_hours", "long"),
    ("interests", [1, 2]), ("interests", [f"w{i}" for i in range(11)]), ("unknown", "x"),
])
def test_clean_preference_rejects(key, value):
    with pytest.raises(ValueError):
        clean_preference(key, value)


# ---------------- sample data ----------------

def test_seed_fills_every_page_and_is_repeatable(env):  # noqa: F811
    from scripts import seed_demo

    done = seed_demo.seed()
    assert len(done) == len(seed_demo.TRIPS)
    statuses = {d["status"] for d in done}
    assert {"approved", "awaiting_approval"} <= statuses
    store = sqlite_store.get_store()
    for user in seed_demo.USERS:
        assert store.list_trips(user), f"{user} has no trips"
        assert store.get_preferences(user), f"{user} has no preferences"
    approved = next(d for d in done if d["status"] == "approved")
    assert store.get_trip(approved["id"])["versions"][-1]["approved"] == 1
    runner = runner_mod.get_runner()
    assert all(runner.view(d["id"])["itinerary"]["days"] for d in done)
    assert seed_demo.seed() == []  # second run adds nothing
    assert len(seed_demo.seed(do_reset=True)) == len(seed_demo.TRIPS)
