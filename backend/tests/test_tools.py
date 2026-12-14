from datetime import date, timedelta

import pytest

from app.tools import TOOLS, TOOLS_BY_NAME, estimate_budget, get_route, get_weather, search_travel_knowledge
from app.tools import common, route as route_mod, weather as weather_mod
from app.tools.common import ToolError


def _boom(*a, **k):
    raise ToolError("simulated outage")


# ---------- registry ----------

def test_tools_have_names_descriptions_and_schemas():
    assert {t.name for t in TOOLS} == {"get_route", "get_weather", "estimate_budget", "search_travel_knowledge"}
    for t in TOOLS:
        assert len(t.description) > 40
        assert t.args_schema.model_json_schema()["properties"]


# ---------- budget (pure python) ----------

def test_budget_line_items_add_up_and_marked_estimate():
    b = estimate_budget(500, days=5, travellers=2, transport_mode="own_car", stay_tier="standard",
                        activities=["baltit_fort"])
    assert b["is_estimate"] is True
    assert b["subtotal_pkr"] == sum(i["amount_pkr"] for i in b["line_items"] if i["category"] != "buffer")
    assert b["total_pkr"] == b["subtotal_pkr"] + b["by_category"]["buffer"]
    assert b["inputs"]["nights"] == 4 and b["inputs"]["rooms"] == 1


def test_budget_cheaper_tiers_cost_less():
    totals = [estimate_budget(574, 5, 2, "own_car", t)["total_pkr"] for t in ("budget", "standard", "comfort", "luxury")]
    assert totals == sorted(totals)


def test_budget_bus_cheaper_than_hired_car_for_solo():
    bus = estimate_budget(574, 5, 1, "bus", "budget")["total_pkr"]
    car = estimate_budget(574, 5, 1, "hired_car", "budget")["total_pkr"]
    assert bus < car


def test_budget_flight_needs_known_destination():
    b = estimate_budget(0, 4, 2, "flight", "standard", destination="Skardu", local_km=150)
    assert any(i["label"] == "Flights" for i in b["line_items"])
    with pytest.raises(ValueError):
        estimate_budget(0, 4, 2, "flight", "standard", destination="Murree")


def test_budget_group_activity_not_multiplied():
    one = estimate_budget(100, 2, 1, activities=["khunjerab_trip"])
    four = estimate_budget(100, 2, 4, activities=["khunjerab_trip"])
    get = lambda b: next(i["amount_pkr"] for i in b["line_items"] if "Khunjerab" in i["label"])
    assert get(one) == get(four)


def test_budget_unknown_activity_noted():
    b = estimate_budget(100, 2, 1, activities=["skydiving"])
    assert "skydiving" in b["notes"][0]


# ---------- route ----------

def test_route_fallback_when_apis_down(monkeypatch):
    monkeypatch.setattr(route_mod, "http_get_json", _boom)
    r = get_route("Islamabad", "Hunza")
    assert r["source"] == "fallback"
    assert r["distance_km"] > 500
    assert "unavailable" in r["notes"][0].lower()


def test_route_fallback_respects_babusar_closure(monkeypatch):
    monkeypatch.setattr(route_mod, "http_get_json", _boom)
    open_ = get_route("Islamabad", "Hunza")
    closed = get_route("Islamabad", "Hunza", closures=["Babusar"])
    assert closed["distance_km"] > open_["distance_km"]
    assert closed["closures_avoided"]


def test_route_unknown_pair_offline_is_flagged(monkeypatch):
    monkeypatch.setattr(route_mod, "http_get_json", _boom)
    r = get_route("Somewhere Nowhere", "Hunza")
    assert r["source"] == "unavailable" and "error" in r


def test_seasonal_closures():
    assert any(c["closure"] == "babusar" for c in route_mod.seasonal_closures("2026-12-20"))
    assert route_mod.seasonal_closures("2026-07-20") == []


@pytest.mark.live
def test_route_live_islamabad_hunza():
    r = get_route("Islamabad", "Hunza")
    assert r["source"] == "osrm"
    assert 450 < r["distance_km"] < 800
    assert r["duration_hours"] > r["osrm_duration_hours"]  # mountain adjustment
    assert len(r["geometry"]) > 10


@pytest.mark.live
def test_route_live_babusar_detour():
    r = get_route("Islamabad", "Hunza", closures=["babusar"])
    assert "Babusar Pass (N-15)" in r["closures_avoided"]
    assert "Babusar Pass (N-15)" not in r["crosses"]


# ---------- weather ----------

def test_weather_past_date_rejected():
    with pytest.raises(ToolError):
        get_weather("Hunza", "2020-01-01", 3)


def test_weather_warning_logic():
    assert weather_mod._warning(95, 40, 2, 0, 10)  # thunderstorm
    assert weather_mod._warning(63, 85, 12, 0, 10)
    assert weather_mod._warning(1, 10, 0, 0, 5) is None


def test_weather_parses_forecast(monkeypatch):
    start = date.today() + timedelta(days=1)
    fake = {"daily": {
        "time": [(start + timedelta(days=i)).isoformat() for i in range(2)],
        "weather_code": [0, 95], "temperature_2m_max": [20, 18], "temperature_2m_min": [8, 7],
        "precipitation_probability_max": [5, 90], "precipitation_sum": [0, 20], "snowfall_sum": [0, 0],
    }}
    monkeypatch.setattr(weather_mod, "http_get_json", lambda *a, **k: fake)
    w = get_weather("Hunza", start.isoformat(), 2)
    assert w["is_forecast"] and w["any_warning"]
    assert w["days"][0]["travel_warning"] is None and w["days"][1]["condition"] == "thunderstorm"


@pytest.mark.live
def test_weather_live_hunza():
    start = (date.today() + timedelta(days=2)).isoformat()
    w = get_weather("Hunza", start, 3)
    assert w["source"] == "open-meteo-forecast" and len(w["days"]) == 3
    assert all(d["temp_max_c"] is not None for d in w["days"])


@pytest.mark.live
def test_weather_live_beyond_horizon_uses_archive():
    start = (date.today() + timedelta(days=40)).isoformat()
    w = get_weather("Skardu", start, 2)
    assert w["is_forecast"] is False and w["days"][0]["date"] == start


# ---------- knowledge ----------

def test_knowledge_returns_cited_chunks():
    r = search_travel_knowledge("Babusar pass closed in winter", 3)
    assert r["results"] and r["sources"]
    assert "seasonal_closures.md" in r["sources"]


def test_knowledge_hunza_stay():
    r = TOOLS_BY_NAME["search_travel_knowledge"].invoke({"query": "where to stay in Hunza Karimabad or Passu", "k": 3})
    assert any(x["source"] in ("hunza.md", "trip_tradeoffs.md") for x in r["results"])


def test_place_finder():
    assert common.find_places_in_text("5 days from Islamabad to Karimabad") == ["islamabad", "hunza"]
    assert common.find_places_in_text("1 day from Multan to Sukkar") == ["multan", "sukkur"]


def test_knowledge_filters_irrelevant_destination():
    r = search_travel_knowledge("Sukkur where to stay main sights", 4)
    assert r["results"] == [] and r["sources"] == []
