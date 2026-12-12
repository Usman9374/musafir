"""Print real outputs from every tool.  Run: python -m app.tools.demo"""
from __future__ import annotations

import json
from datetime import date, timedelta

from app.tools import TOOLS_BY_NAME


def show(title: str, data: dict) -> None:
    print(f"\n=== {title} ===")
    if "geometry" in data:
        data = {**data, "geometry": f"<{len(data['geometry'])} points>"}
    print(json.dumps(data, indent=2, ensure_ascii=False)[:2500])


def main() -> None:
    start = (date.today() + timedelta(days=3)).isoformat()
    route = TOOLS_BY_NAME["get_route"].invoke({"origin": "Islamabad", "destination": "Hunza"})
    show("get_route Islamabad -> Hunza", route)
    show(
        "get_route Islamabad -> Hunza, Babusar closed",
        TOOLS_BY_NAME["get_route"].invoke(
            {"origin": "Islamabad", "destination": "Hunza", "closures": ["babusar"]}
        ),
    )
    show("get_weather Hunza", TOOLS_BY_NAME["get_weather"].invoke({"location": "Hunza", "start_date": start, "days": 5}))
    show(
        "estimate_budget",
        TOOLS_BY_NAME["estimate_budget"].invoke(
            {
                "distance_km": route["distance_km"], "days": 5, "travellers": 2,
                "transport_mode": "own_car", "stay_tier": "standard",
                "activities": ["baltit_fort", "attabad_boat_ride"],
            }
        ),
    )
    res = TOOLS_BY_NAME["search_travel_knowledge"].invoke({"query": "when is Babusar pass closed", "k": 3})
    for r in res["results"]:
        r["text"] = r["text"][:200] + "..."
    show("search_travel_knowledge", res)


if __name__ == "__main__":
    main()
