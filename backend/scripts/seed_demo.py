"""Fill the database with sample users, preferences and trips so every page has something to show.

    python -m scripts.seed_demo            # add the sample data (skips trips that already exist)
    python -m scripts.seed_demo --reset    # delete the sample users' data first, then add it again

Every trip goes through the real LangGraph agent (same nodes, tools, validator and approval step),
but offline: the rule-based planner instead of the LLM, cached routes instead of OSRM and fixed
sample weather instead of Open-Meteo. So it needs no API keys or network and gives the same result
every time. Sample weather is labelled "sample data" in the itinerary.
"""
from __future__ import annotations

import argparse
import contextlib
import sys
from datetime import date, timedelta
from pathlib import Path
from typing import Iterator

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# a few days of each kind so the itinerary shows sunny, cloudy and rainy days
WEATHER_PATTERN = [
    ("clear", 18, 6, 5, None),
    ("partly cloudy", 16, 5, 20, None),
    ("clear", 19, 7, 0, None),
    ("light rain", 13, 4, 65, "light rain, 65% chance, roads may be slippery"),
    ("partly cloudy", 15, 5, 25, None),
    ("clear", 17, 6, 10, None),
    ("overcast", 14, 4, 35, None),
]

USERS = ["demo", "ali", "sara"]

# (user, goal, form constraints, steps after the first plan)
TRIPS: list[tuple[str, str, dict | None, list[dict]]] = [
    ("demo", "5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays", None, [{"approve": True}]),
    ("demo", "6 days from Islamabad to Skardu for 2 people, budget PKR 140,000", None,
     [{"change": {"budget_pkr": 120000}}, {"approve": True}]),
    ("demo", "3 day family trip from Lahore to Murree for 4 people, budget 60k", None, []),
    ("demo", "6 days Islamabad to Hunza PKR 150000", None, [{"change": {"road_closure": "babusar"}}]),
    ("demo", "4 days Islamabad to Swat, PKR 50,000", None,
     [{"reject": "too expensive, make it 45k"}]),
    ("demo", "6 days Islamabad to Fairy Meadows, PKR 120,000, adventure", None, [{"approve": True}]),
    ("ali", "4 days solo trip Islamabad to Naran by bus, PKR 45,000", None, [{"approve": True}]),
    ("ali", "7 days from Islamabad to Skardu and Hunza, PKR 250,000, 2 people", None, []),
    ("sara", "5 days family trip Islamabad to Swat for 5 people, comfortable stays, PKR 200,000", None,
     [{"approve": True}]),
    ("sara", "3 days Islamabad to Murree, PKR 90,000, comfortable stays", None, []),
]

# preferences each user typed in themselves (approved trips add more on top)
PREFERENCES = {
    "demo": {"home_city": "Islamabad", "max_drive_hours": 8},
    "ali": {"home_city": "Rawalpindi", "transport_mode": "bus", "interests": ["adventure", "budget"]},
    "sara": {"home_city": "Islamabad", "travellers": 5, "stay_tier": "comfort", "interests": ["family", "relaxed"]},
}


def sample_weather(location: str, start_date: str, days: int) -> dict:
    start = date.fromisoformat(start_date)
    out = []
    for i in range(days):
        cond, hi, lo, rain, warn = WEATHER_PATTERN[(i + len(location)) % len(WEATHER_PATTERN)]
        out.append({"date": (start + timedelta(days=i)).isoformat(), "temp_max_c": hi, "temp_min_c": lo,
                    "rain_chance_pct": rain, "precipitation_mm": 4 if warn else 0, "snowfall_cm": 0,
                    "condition": cond, "travel_warning": warn})
    return {"location": {"name": location}, "is_forecast": True, "source": "open-meteo-forecast (sample data)",
            "notes": [], "any_warning": any(d["travel_warning"] for d in out), "days": out}


@contextlib.contextmanager
def offline() -> Iterator[None]:
    """Rules planner, cached routes and sample weather, put back afterwards."""
    from langchain_core.tools import StructuredTool

    import app.tools as tools_pkg
    from app import llm as llm_mod
    from app.llm import LLMClient
    from app.tools import route as route_mod
    from app.tools import weather as weather_mod
    from app.tools.common import ToolError

    def no_http(*a, **k):
        raise ToolError("live routing off while seeding sample data")

    real_weather = tools_pkg.TOOLS_BY_NAME["get_weather"]
    real_http = route_mod.http_get_json
    tools_pkg.TOOLS_BY_NAME["get_weather"] = StructuredTool.from_function(
        func=sample_weather, name="get_weather", description=real_weather.description,
        args_schema=weather_mod.WeatherInput)
    route_mod.http_get_json = no_http
    llm_mod.set_llm(LLMClient(providers=[]))
    try:
        yield
    finally:
        tools_pkg.TOOLS_BY_NAME["get_weather"] = real_weather
        route_mod.http_get_json = real_http
        llm_mod.set_llm(None)


def reset(store) -> int:
    n = 0
    for u in USERS:
        n += store._exec("DELETE FROM trips WHERE user_id = ?", (u,)).rowcount
        store.delete_preference(u)
    return n


def run_steps(runner, tid: str, steps: list[dict]) -> None:
    for s in steps:
        if "change" in s:
            runner.change(tid, s["change"], sync=True)
        elif "reject" in s:
            runner.resume(tid, {"action": "reject", "feedback": s["reject"]}, expect="approval", sync=True)
        elif s.get("approve"):
            runner.resume(tid, {"action": "approve"}, expect="approval", sync=True)


def seed(do_reset: bool = False) -> list[dict]:
    from app.memory.sqlite_store import get_store
    from app.workflows.runner import get_runner

    store, runner = get_store(), get_runner()
    if do_reset:
        print(f"removed {reset(store)} old sample trips")
    done = []
    with offline():
        for user, prefs in PREFERENCES.items():
            store.set_preferences(user, prefs, source="user")
        for user, goal, form, steps in TRIPS:
            if any(t["goal"] == goal for t in store.list_trips(user)):
                print(f"skip   {user:5} {goal[:60]} (already there)")
                continue
            tid = runner.start(goal, user, form, sync=True)
            run_steps(runner, tid, steps)
            v = runner.view(tid)
            total = (v.get("itinerary") or {}).get("total_est_cost_pkr")
            print(f"added  {user:5} {tid}  {v['status']:18} PKR {total or 0:>9,}  {goal[:50]}")
            done.append({"user": user, "id": tid, "status": v["status"], "total": total})
    return done


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reset", action="store_true", help="delete the sample users' trips and preferences first")
    args = ap.parse_args()
    import logging
    logging.basicConfig(level=logging.WARNING)
    done = seed(args.reset)
    print(f"\n{len(done)} trips added for users {', '.join(USERS)}. Switch user in the app header to see each one.")


if __name__ == "__main__":
    main()
