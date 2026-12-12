"""Musafir tools, registered as LangChain StructuredTools with pydantic schemas."""
from __future__ import annotations

from langchain_core.tools import StructuredTool

from app.tools.budget import BudgetInput, estimate_budget
from app.tools.knowledge import KnowledgeInput, search_travel_knowledge
from app.tools.route import RouteInput, get_route
from app.tools.weather import WeatherInput, get_weather

TOOL_SPECS = {
    "get_route": (
        get_route,
        RouteInput,
        "Driving route between two places in Pakistan. Returns distance_km, realistic duration_hours "
        "(adjusted for mountain roads), passes crossed and route geometry. Pass known closures "
        "(e.g. 'babusar') to get a detour. source='fallback' means cached, approximate data.",
    ),
    "get_weather": (
        get_weather,
        WeatherInput,
        "Daily weather for a place in Pakistan from Open-Meteo: min/max temperature, rain chance, "
        "condition and a travel_warning per day. Beyond 16 days it returns last year's same dates.",
    ),
    "estimate_budget": (
        estimate_budget,
        BudgetInput,
        "Estimate trip cost in PKR from distance, days, travellers, transport mode, stay tier and "
        "activities. Returns a line-item breakdown. Always an estimate; nothing is booked.",
    ),
    "search_travel_knowledge": (
        search_travel_knowledge,
        KnowledgeInput,
        "Search the Musafir travel guides (Hunza, Skardu, Naran, Swat, Murree, KKH safety, seasonal "
        "closures, stay tiers, trade-offs). Returns text chunks with their source document.",
    ),
}

TOOLS: list[StructuredTool] = [
    StructuredTool.from_function(func=fn, name=name, description=desc, args_schema=schema)
    for name, (fn, schema, desc) in TOOL_SPECS.items()
]
TOOLS_BY_NAME = {t.name: t for t in TOOLS}

__all__ = ["TOOLS", "TOOLS_BY_NAME", "TOOL_SPECS", "get_route", "get_weather", "estimate_budget", "search_travel_knowledge"]
