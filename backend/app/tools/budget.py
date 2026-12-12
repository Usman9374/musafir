"""estimate_budget: pure-Python cost calculator over a rates table. Always an estimate."""
from __future__ import annotations

import math
from typing import Any, Literal

from pydantic import BaseModel, Field

RATES_VERSION = "2026-12 rough estimates"

TransportMode = Literal["own_car", "hired_car", "bus", "flight"]
StayTier = Literal["budget", "standard", "comfort", "luxury"]

RATES: dict[str, Any] = {
    "fuel_pkr_per_litre": 275,
    "car_km_per_litre": 11,  # loaded car on mountain roads
    "tolls_parking_per_travel_day": 1500,
    "hired_car_per_day": 9000,  # car + driver, fuel extra
    "driver_allowance_per_day": 2500,  # driver food and stay
    "bus_pkr_per_km_per_person": 9,
    "local_transport_per_day": 3000,  # per group, for bus/flight trips
    "flight_one_way_per_person": {"gilgit": 28000, "hunza": 28000, "skardu": 30000, "chitral": 22000},
    "rooms_per_traveller": 0.5,  # two people per room
    "hotel_per_room_night": {"budget": 4000, "standard": 8000, "comfort": 15000, "luxury": 30000},
    "food_per_person_day": {"budget": 1800, "standard": 2500, "comfort": 3500, "luxury": 5000},
    "buffer_pct": 10,
}

# per_person=True: cost x travellers. Otherwise a flat group cost (jeep hire etc).
ACTIVITIES: dict[str, dict[str, Any]] = {
    "baltit_fort": {"label": "Baltit Fort entry", "cost": 1000, "per_person": True},
    "altit_fort": {"label": "Altit Fort entry", "cost": 1000, "per_person": True},
    "attabad_boat_ride": {"label": "Attabad Lake boat ride", "cost": 1500, "per_person": True},
    "hussaini_bridge": {"label": "Hussaini suspension bridge", "cost": 300, "per_person": True},
    "khunjerab_trip": {"label": "Khunjerab Pass day trip (jeep + park fee)", "cost": 14000, "per_person": False},
    "eagles_nest": {"label": "Eagle's Nest sunset (jeep)", "cost": 3000, "per_person": False},
    "passu_cones_hike": {"label": "Passu Cones viewpoint hike", "cost": 0, "per_person": True},
    "fairy_meadows_jeep": {"label": "Fairy Meadows jeep (Raikot-Tato)", "cost": 10000, "per_person": False},
    "deosai_jeep": {"label": "Deosai Plains jeep day", "cost": 15000, "per_person": False},
    "shangrila_entry": {"label": "Shangrila resort entry", "cost": 500, "per_person": True},
    "shigar_fort": {"label": "Shigar Fort entry", "cost": 1000, "per_person": True},
    "saif_ul_malook_jeep": {"label": "Lake Saif-ul-Malook jeep", "cost": 6000, "per_person": False},
    "malam_jabba_chairlift": {"label": "Malam Jabba chairlift", "cost": 2500, "per_person": True},
    "mahodand_jeep": {"label": "Mahodand Lake jeep from Kalam", "cost": 7000, "per_person": False},
    "murree_chairlift": {"label": "Patriata chairlift", "cost": 1000, "per_person": True},
    "guided_walk": {"label": "Local guide, half day", "cost": 3000, "per_person": False},
}


class BudgetInput(BaseModel):
    distance_km: float = Field(..., ge=0, description="One-way road distance in km (from get_route)")
    days: int = Field(..., ge=1, le=30, description="Total trip days")
    travellers: int = Field(1, ge=1, le=20, description="Number of people")
    transport_mode: TransportMode = Field("own_car", description="own_car, hired_car, bus or flight")
    stay_tier: StayTier = Field("standard", description="budget, standard, comfort or luxury")
    activities: list[str] = Field(default_factory=list, description=f"Activity keys: {', '.join(ACTIVITIES)}")
    round_trip: bool = Field(True, description="Include the drive back")
    destination: str | None = Field(None, description="Main destination, needed for flight fares")
    local_km: float = Field(0, ge=0, description="Extra local driving km at the destination")


def estimate_budget(
    distance_km: float,
    days: int,
    travellers: int = 1,
    transport_mode: str = "own_car",
    stay_tier: str = "standard",
    activities: list[str] | None = None,
    round_trip: bool = True,
    destination: str | None = None,
    local_km: float = 0,
) -> dict[str, Any]:
    """Line-item cost estimate in PKR. Always marked is_estimate: true."""
    r = RATES
    activities = activities or []
    if stay_tier not in r["hotel_per_room_night"]:
        raise ValueError(f"unknown stay_tier '{stay_tier}'")
    nights = max(days - 1, 0)
    rooms = max(1, math.ceil(travellers * r["rooms_per_traveller"]))
    road_km = distance_km * (2 if round_trip else 1) + local_km
    travel_days = 2 if round_trip else 1
    items: list[dict[str, Any]] = []
    notes: list[str] = []

    def add(category: str, label: str, amount: float, basis: str) -> None:
        items.append({"category": category, "label": label, "amount_pkr": int(round(amount)), "basis": basis})

    fuel_per_km = r["fuel_pkr_per_litre"] / r["car_km_per_litre"]
    if transport_mode == "own_car":
        add("transport", "Fuel", road_km * fuel_per_km, f"{road_km:.0f} km at ~{fuel_per_km:.0f} PKR/km")
        add("transport", "Tolls and parking", travel_days * r["tolls_parking_per_travel_day"], f"{travel_days} travel days")
    elif transport_mode == "hired_car":
        add("transport", "Car with driver", days * r["hired_car_per_day"], f"{days} days")
        add("transport", "Fuel", road_km * fuel_per_km, f"{road_km:.0f} km at ~{fuel_per_km:.0f} PKR/km")
        add("transport", "Driver allowance", days * r["driver_allowance_per_day"], f"{days} days")
        add("transport", "Tolls and parking", travel_days * r["tolls_parking_per_travel_day"], f"{travel_days} travel days")
    elif transport_mode == "bus":
        legs = 2 if round_trip else 1
        add("transport", "Coach tickets", distance_km * legs * r["bus_pkr_per_km_per_person"] * travellers,
            f"{travellers} x {legs} legs x {distance_km:.0f} km")
        add("transport", "Local transport", days * r["local_transport_per_day"], f"{days} days, shared")
    elif transport_mode == "flight":
        dest = (destination or "").lower()
        fare = next((v for k, v in r["flight_one_way_per_person"].items() if k in dest), None)
        if fare is None:
            raise ValueError(f"no flight fare for '{destination}'; flights only to Gilgit, Skardu, Chitral")
        legs = 2 if round_trip else 1
        add("transport", "Flights", fare * legs * travellers, f"{travellers} x {legs} legs at ~{fare:,} PKR")
        add("transport", "Local car hire", days * (r["hired_car_per_day"] + r["driver_allowance_per_day"]), f"{days} days")
        add("transport", "Local fuel", local_km * fuel_per_km, f"{local_km:.0f} local km")
        notes.append("Northern flights are often cancelled in bad weather; keep a spare day.")
    else:
        raise ValueError(f"unknown transport_mode '{transport_mode}'")

    add("stay", f"Hotel ({stay_tier})", nights * rooms * r["hotel_per_room_night"][stay_tier],
        f"{nights} nights x {rooms} room(s) x {r['hotel_per_room_night'][stay_tier]:,}")
    add("food", "Meals", days * travellers * r["food_per_person_day"][stay_tier],
        f"{days} days x {travellers} x {r['food_per_person_day'][stay_tier]:,}")

    unknown = []
    for a in activities:
        act = ACTIVITIES.get(a)
        if not act:
            unknown.append(a)
            continue
        amount = act["cost"] * (travellers if act["per_person"] else 1)
        add("activities", act["label"], amount, "per person" if act["per_person"] else "per group")
    if unknown:
        notes.append(f"Unpriced activities ignored: {', '.join(unknown)}")

    subtotal = sum(i["amount_pkr"] for i in items)
    buffer = int(round(subtotal * r["buffer_pct"] / 100))
    add("buffer", f"Contingency ({r['buffer_pct']}%)", buffer, "of subtotal")
    total = subtotal + buffer
    by_cat: dict[str, int] = {}
    for i in items:
        by_cat[i["category"]] = by_cat.get(i["category"], 0) + i["amount_pkr"]
    return {
        "currency": "PKR",
        "line_items": items,
        "by_category": by_cat,
        "subtotal_pkr": subtotal,
        "total_pkr": total,
        "per_person_pkr": int(round(total / travellers)),
        "per_day_pkr": int(round(total / days)),
        "inputs": {
            "distance_km": distance_km, "days": days, "travellers": travellers,
            "transport_mode": transport_mode, "stay_tier": stay_tier, "activities": activities,
            "round_trip": round_trip, "nights": nights, "rooms": rooms,
        },
        "notes": notes,
        "rates_version": RATES_VERSION,
        "is_estimate": True,
        "source": "musafir-rates-table",
    }
