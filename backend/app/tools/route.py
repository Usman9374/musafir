"""get_route: Nominatim geocoding + OSRM driving route, with closures and a fallback table."""
from __future__ import annotations

from datetime import date
from typing import Any

from pydantic import BaseModel, Field

from app.tools.common import GAZETTEER, ToolError, haversine_km, http_get_json, lookup_place

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
OSRM_URL = "https://router.project-osrm.org/route/v1/driving"

# Mountain roads (KKH, Babusar, Naran, Skardu road) are much slower than OSRM's
# default speed profile assumes. Distance north of this latitude is treated as
# mountain road and its time multiplied by MOUNTAIN_FACTOR.
MOUNTAIN_LAT = 34.25
MOUNTAIN_FACTOR = 2.0

# Passes / road sections that can be closed, and the waypoint that avoids them.
CLOSABLE_POINTS: dict[str, dict[str, Any]] = {
    "babusar": {
        "label": "Babusar Pass (N-15)",
        "lat": 35.148,
        "lon": 74.044,
        "detour_via": [("Besham (KKH)", 34.93, 72.88)],
        "season_closed_months": [11, 12, 1, 2, 3, 4, 5],
        "season_note": "usually closed by snow from about November to late May or June",
    },
    "khunjerab": {
        "label": "Khunjerab Pass",
        "lat": 36.85,
        "lon": 75.428,
        "detour_via": [],
        "season_closed_months": [12, 1, 2, 3],
        "season_note": "usually closed to tourists from December to March",
    },
    "naran road": {
        "label": "Naran-Babusar road above Naran",
        "lat": 35.05,
        "lon": 73.85,
        "detour_via": [("Besham (KKH)", 34.93, 72.88)],
        "season_closed_months": [12, 1, 2, 3, 4],
        "season_note": "above Naran the road is snowbound in winter",
    },
}

CLOSURE_HIT_KM = 12.0

# (origin, destination) -> {variant: (km, hours)}; hours already mountain-adjusted.
# Used only when OSRM/Nominatim are unreachable, and always flagged as fallback.
FALLBACK_TABLE: dict[tuple[str, str], dict[str, tuple[float, float]]] = {
    ("islamabad", "hunza"): {"babusar": (574, 12.5), "kkh": (669, 14.5)},
    ("islamabad", "gilgit"): {"babusar": (480, 10.5), "kkh": (575, 12.5)},
    ("islamabad", "skardu"): {"babusar": (644, 14.0), "kkh": (740, 16.0)},
    ("islamabad", "naran"): {"default": (252, 5.5)},
    ("islamabad", "kaghan"): {"default": (230, 5.0)},
    ("islamabad", "swat"): {"default": (233, 4.0)},
    ("islamabad", "kalam"): {"default": (330, 7.0)},
    ("islamabad", "murree"): {"default": (62, 1.5)},
    ("islamabad", "lahore"): {"default": (375, 4.5)},
    ("islamabad", "chitral"): {"default": (410, 9.0)},
    ("islamabad", "fairy meadows"): {"babusar": (520, 12.0), "kkh": (610, 14.0)},
    ("islamabad", "muzaffarabad"): {"default": (140, 3.5)},
    ("islamabad", "neelum"): {"default": (230, 7.0)},
    ("gilgit", "hunza"): {"default": (100, 2.5)},
    ("hunza", "passu"): {"default": (50, 1.2)},
    ("hunza", "khunjerab pass"): {"default": (155, 3.5)},
    ("gilgit", "skardu"): {"default": (170, 4.5)},
    ("naran", "hunza"): {"babusar": (330, 7.5)},
    ("naran", "gilgit"): {"babusar": (240, 6.0)},
    ("naran", "skardu"): {"babusar": (410, 10.5)},
    ("naran", "fairy meadows"): {"babusar": (190, 5.0)},
    ("islamabad", "dasu"): {"default": (318, 6.5)},
    ("dasu", "hunza"): {"default": (360, 9.0)},
    ("dasu", "gilgit"): {"default": (260, 6.5)},
    ("dasu", "skardu"): {"default": (430, 11.0)},
    ("dasu", "fairy meadows"): {"default": (215, 5.5)},
    ("lahore", "murree"): {"default": (330, 5.0)},
}


class RouteInput(BaseModel):
    origin: str = Field(..., description="Start town or city in Pakistan, e.g. 'Islamabad'")
    destination: str = Field(..., description="End town or valley in Pakistan, e.g. 'Hunza'")
    closures: list[str] = Field(
        default_factory=list,
        description="Known closed passes or roads to avoid, e.g. ['babusar']",
    )
    travel_date: str | None = Field(
        None, description="ISO date of travel; used only to add seasonal closure warnings"
    )


def geocode(name: str) -> dict[str, Any]:
    """Gazetteer first (fast and offline), then Nominatim restricted to Pakistan."""
    hit = lookup_place(name)
    if hit:
        return hit
    data = http_get_json(
        NOMINATIM_URL,
        {"q": name, "format": "json", "limit": 1, "countrycodes": "pk"},
        retries=1,
    )
    if not data:
        raise ToolError(f"could not find '{name}' in Pakistan")
    d = data[0]
    return {
        "name": d.get("display_name", name).split(",")[0],
        "lat": float(d["lat"]),
        "lon": float(d["lon"]),
        "source": "nominatim",
    }


def _osrm(points: list[tuple[float, float]]) -> dict[str, Any]:
    coords = ";".join(f"{lon:.5f},{lat:.5f}" for lat, lon in points)
    data = http_get_json(
        f"{OSRM_URL}/{coords}", {"overview": "simplified", "geometries": "geojson"}
    )
    if data.get("code") != "Ok" or not data.get("routes"):
        raise ToolError(f"osrm returned {data.get('code')}")
    return data["routes"][0]


def _mountain_adjusted_hours(geometry: list[list[float]], osrm_hours: float) -> tuple[float, float]:
    total = mountain = 0.0
    for (lon1, lat1), (lon2, lat2) in zip(geometry, geometry[1:]):
        seg = haversine_km(lat1, lon1, lat2, lon2)
        total += seg
        if (lat1 + lat2) / 2 > MOUNTAIN_LAT:
            mountain += seg
    frac = mountain / total if total else 0.0
    hours = osrm_hours * ((1 - frac) + frac * MOUNTAIN_FACTOR)
    return round(hours, 1), round(frac, 2)


def _passes_near(geometry: list[list[float]], lat: float, lon: float) -> bool:
    return any(haversine_km(lat, lon, la, lo) <= CLOSURE_HIT_KM for lo, la in geometry)


def _normalise_closure(c: str) -> str | None:
    c = c.lower().strip()
    for key in CLOSABLE_POINTS:
        if key in c or c in key:
            return key
    if "kaghan" in c or "naran" in c:
        return "naran road"
    return None


def seasonal_closures(travel_date: str | None) -> list[dict[str, str]]:
    if not travel_date:
        return []
    try:
        month = date.fromisoformat(travel_date).month
    except ValueError:
        return []
    return [
        {"closure": k, "label": v["label"], "note": v["season_note"]}
        for k, v in CLOSABLE_POINTS.items()
        if month in v["season_closed_months"]
    ]


def get_route(
    origin: str,
    destination: str,
    closures: list[str] | None = None,
    travel_date: str | None = None,
) -> dict[str, Any]:
    """Driving route between two places in Pakistan, avoiding known closures."""
    closures = closures or []
    keys = [k for k in (_normalise_closure(c) for c in closures) if k]
    unknown = [c for c in closures if not _normalise_closure(c)]
    notes: list[str] = []
    try:
        o, d = geocode(origin), geocode(destination)
        route = _osrm([(o["lat"], o["lon"]), (d["lat"], d["lon"])])
        geometry = route["geometry"]["coordinates"]
        via: list[str] = []
        avoided: list[str] = []
        blocked: list[str] = []
        for key in keys:
            cp = CLOSABLE_POINTS[key]
            if not _passes_near(geometry, cp["lat"], cp["lon"]):
                continue
            if not cp["detour_via"]:
                blocked.append(cp["label"])
                continue
            pts = [(o["lat"], o["lon"])] + [(la, lo) for _, la, lo in cp["detour_via"]] + [
                (d["lat"], d["lon"])
            ]
            alt = _osrm(pts)
            if _passes_near(alt["geometry"]["coordinates"], cp["lat"], cp["lon"]):
                blocked.append(cp["label"])
                continue
            route, geometry = alt, alt["geometry"]["coordinates"]
            via += [n for n, _, _ in cp["detour_via"]]
            avoided.append(cp["label"])
            notes.append(f"Rerouted via {', '.join(n for n, _, _ in cp['detour_via'])} to avoid {cp['label']}.")
        osrm_hours = route["duration"] / 3600
        hours, mountain_frac = _mountain_adjusted_hours(geometry, osrm_hours)
        crosses = [
            v["label"] for k, v in CLOSABLE_POINTS.items() if _passes_near(geometry, v["lat"], v["lon"])
        ]
        for c in unknown:
            notes.append(f"Closure '{c}' is not a known pass; could not verify it against the route.")
        if blocked:
            notes.append(f"No detour found around: {', '.join(blocked)}. Route is blocked.")
        return {
            "origin": o,
            "destination": d,
            "distance_km": round(route["distance"] / 1000, 1),
            "duration_hours": hours,
            "osrm_duration_hours": round(osrm_hours, 1),
            "mountain_fraction": mountain_frac,
            "via": via,
            "crosses": crosses,
            "closures_avoided": avoided,
            "blocked_by": blocked,
            "seasonal_warnings": seasonal_closures(travel_date),
            "geometry": geometry,
            "notes": notes
            + ["Drive time adjusted for mountain roads; real time depends on traffic, weather and stops."],
            "source": "osrm",
        }
    except ToolError as exc:
        return _fallback(origin, destination, keys, travel_date, str(exc))


def _table_leg(on: str, dn: str, keys: list[str]) -> tuple[float, float, str, list[str], list[str]] | None:
    """(km, hours, variant, via, avoided) from the cached table, picking the open variant."""
    entry = FALLBACK_TABLE.get((on, dn)) or FALLBACK_TABLE.get((dn, on))
    if not entry:
        return None
    via: list[str] = []
    avoided: list[str] = []
    if "babusar" in entry and "babusar" not in keys and "naran road" not in keys:
        variant = "babusar"
    elif "kkh" in entry:
        variant = "kkh"
        if "babusar" in keys or "naran road" in keys:
            via, avoided = ["Besham (KKH)"], [CLOSABLE_POINTS["babusar"]["label"]]
    else:
        variant = next(iter(entry))
    km, hours = entry[variant]
    return float(km), float(hours), variant, via, avoided


FALLBACK_HUBS = ["islamabad", "gilgit"]


def _chain_via_hub(on: str, dn: str, o: dict | None, d: dict | None, keys: list[str]):
    """Chain two cached legs through a hub town (Islamabad for the plains, Gilgit for the north),
    but only when the hub is roughly on the way."""
    if not (o and d):
        return None
    road_guess = haversine_km(o["lat"], o["lon"], d["lat"], d["lon"]) * 1.4
    best = None
    for hub in FALLBACK_HUBS:
        if hub in (on, dn):
            continue
        a, b = _table_leg(on, hub, keys), _table_leg(hub, dn, keys)
        if not (a and b):
            continue
        km = a[0] + b[0]
        if km > 1.5 * road_guess:
            continue  # a big detour: the hub is not on the way
        if best is None or km < best[0]:
            best = (km, a[1] + b[1], b[2], [hub.title()] + a[3] + b[3], a[4] + b[4], hub.title())
    return best


def _fallback(origin: str, destination: str, keys: list[str], travel_date: str | None, err: str) -> dict:
    o, d = lookup_place(origin), lookup_place(destination)
    on = (o or {}).get("name", origin).lower()
    dn = (d or {}).get("name", destination).lower()
    hit = _table_leg(on, dn, keys)
    via: list[str] = []
    avoided: list[str] = []
    entry = None
    if hit:
        km, hours, variant, via, avoided = hit
        entry = True
        quality = "cached table"
    elif chained := _chain_via_hub(on, dn, o, d, keys):
        km, hours, variant, via, avoided, hub = chained
        entry = True
        quality = f"cached table via {hub}"
    elif o and d:
        straight = haversine_km(o["lat"], o["lon"], d["lat"], d["lon"])
        km, hours = round(straight * 1.4, 1), round(straight * 1.4 / 40, 1)
        quality = "straight-line estimate x1.4 at 40 km/h"
        variant = None
    else:
        return {
            "error": f"route unavailable and '{origin}' -> '{destination}' is not in the fallback table",
            "source": "unavailable",
            "live_error": err,
        }
    geometry = [[o["lon"], o["lat"]], [d["lon"], d["lat"]]] if o and d else []
    crosses = [CLOSABLE_POINTS["babusar"]["label"]] if entry and variant == "babusar" else []
    return {
        "origin": o,
        "destination": d,
        "distance_km": float(km),
        "duration_hours": float(hours),
        "via": via,
        "crosses": crosses,
        "closures_avoided": avoided,
        "blocked_by": [],
        "seasonal_warnings": seasonal_closures(travel_date),
        "geometry": geometry,
        "notes": [f"Live routing unavailable ({err[:120]}). Using {quality}; treat as approximate."],
        "source": "fallback",
    }


KNOWN_PLACES = sorted(GAZETTEER)
