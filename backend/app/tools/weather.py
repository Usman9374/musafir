"""get_weather: Open-Meteo daily forecast (or last year's same dates beyond the forecast window)."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from pydantic import BaseModel, Field

from app.tools.common import ToolError, http_get_json, lookup_place

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_HORIZON_DAYS = 15

WMO = {
    0: "clear", 1: "mainly clear", 2: "partly cloudy", 3: "overcast",
    45: "fog", 48: "rime fog", 51: "light drizzle", 53: "drizzle", 55: "heavy drizzle",
    56: "freezing drizzle", 57: "freezing drizzle", 61: "light rain", 63: "rain",
    65: "heavy rain", 66: "freezing rain", 67: "freezing rain", 71: "light snow",
    73: "snow", 75: "heavy snow", 77: "snow grains", 80: "rain showers",
    81: "rain showers", 82: "violent rain showers", 85: "snow showers",
    86: "heavy snow showers", 95: "thunderstorm", 96: "thunderstorm with hail",
    99: "thunderstorm with hail",
}
SEVERE_CODES = {65, 66, 67, 75, 82, 86, 95, 96, 99}


class WeatherInput(BaseModel):
    location: str = Field(..., description="Town or valley in Pakistan, e.g. 'Hunza'")
    start_date: str = Field(..., description="First day, ISO format YYYY-MM-DD")
    days: int = Field(..., ge=1, le=16, description="Number of days to cover (1-16)")


def _locate(name: str) -> dict[str, Any]:
    hit = lookup_place(name)
    if hit:
        return hit
    data = http_get_json(GEOCODE_URL, {"name": name, "count": 1, "country_code": "PK"}, retries=1)
    res = (data or {}).get("results") or []
    if not res:
        from app.tools.route import geocode  # Nominatim knows more small valleys

        return geocode(name)
    r = res[0]
    return {"name": r["name"], "lat": r["latitude"], "lon": r["longitude"], "source": "open-meteo-geocoding"}


def _warning(code: int, rain_chance: float | None, precip: float, snow: float, tmin: float) -> str | None:
    reasons = []
    if code in SEVERE_CODES:
        reasons.append(WMO.get(code, "severe weather"))
    if rain_chance is not None and rain_chance >= 70 and precip >= 5:
        reasons.append(f"{int(rain_chance)}% chance of rain ({precip:.0f} mm)")
    elif precip >= 15:
        reasons.append(f"heavy precipitation ({precip:.0f} mm)")
    if snow >= 2:
        reasons.append(f"snowfall {snow:.0f} cm")
    if tmin <= -15:
        reasons.append(f"extreme cold ({tmin:.0f} C)")
    return "; ".join(reasons) or None


def get_weather(location: str, start_date: str, days: int) -> dict[str, Any]:
    """Daily min/max temperature, rain chance, condition and a travel warning per day."""
    start = date.fromisoformat(start_date)
    today = date.today()
    if start < today:
        raise ToolError("start_date is in the past")
    days = max(1, min(days, 16))
    end = start + timedelta(days=days - 1)
    place = _locate(location)
    common = {
        "latitude": place["lat"],
        "longitude": place["lon"],
        "timezone": "Asia/Karachi",
    }
    if end <= today + timedelta(days=FORECAST_HORIZON_DAYS):
        data = http_get_json(
            FORECAST_URL,
            {
                **common,
                "start_date": start.isoformat(),
                "end_date": end.isoformat(),
                "daily": "weather_code,temperature_2m_max,temperature_2m_min,"
                "precipitation_probability_max,precipitation_sum,snowfall_sum",
            },
        )
        source, is_forecast, shift = "open-meteo-forecast", True, 0
    else:
        # beyond the forecast window: same dates last year as a seasonal guide
        shift = 364
        data = http_get_json(
            ARCHIVE_URL,
            {
                **common,
                "start_date": (start - timedelta(days=shift)).isoformat(),
                "end_date": (end - timedelta(days=shift)).isoformat(),
                "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum",
            },
        )
        source, is_forecast = "open-meteo-archive-last-year", False

    d = data["daily"]
    out = []
    for i, day in enumerate(d["time"]):
        code = int(d["weather_code"][i] or 0)
        tmax = d["temperature_2m_max"][i]
        tmin = d["temperature_2m_min"][i]
        precip = d.get("precipitation_sum", [0] * len(d["time"]))[i] or 0.0
        snow = d.get("snowfall_sum", [0] * len(d["time"]))[i] or 0.0
        rain = (d.get("precipitation_probability_max") or [None] * len(d["time"]))[i]
        if rain is None and not is_forecast:
            rain = 80 if precip >= 5 else 50 if precip >= 1 else 10
        actual = date.fromisoformat(day) + timedelta(days=shift)
        out.append(
            {
                "date": actual.isoformat(),
                "temp_max_c": tmax,
                "temp_min_c": tmin,
                "rain_chance_pct": rain,
                "precipitation_mm": round(precip, 1),
                "snowfall_cm": round(snow, 1),
                "condition": WMO.get(code, "unknown"),
                "travel_warning": _warning(code, rain, precip, snow, tmin if tmin is not None else 0),
            }
        )
    return {
        "location": place,
        "days": out,
        "any_warning": any(x["travel_warning"] for x in out),
        "is_forecast": is_forecast,
        "source": source,
        "notes": []
        if is_forecast
        else [
            "Dates are beyond the 16-day forecast window, so these are observed values for the same "
            "dates last year. Use them as a seasonal guide, not a forecast."
        ],
    }
