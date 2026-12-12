"""Pydantic models shared by the agent and the API (the itinerary JSON contract)."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

StayTier = Literal["budget", "standard", "comfort", "luxury"]
TransportMode = Literal["own_car", "hired_car", "bus", "flight"]
TIER_ORDER: list[str] = ["budget", "standard", "comfort", "luxury"]


class Constraints(BaseModel):
    origin: str | None = None
    destinations: list[str] = Field(default_factory=list)
    days: int | None = Field(None, ge=1, le=30)
    budget_pkr: int | None = Field(None, ge=0)
    travellers: int = Field(1, ge=1, le=20)
    start_date: str | None = None
    preferences: list[str] = Field(default_factory=list)
    stay_tier: StayTier | None = None
    transport_mode: TransportMode | None = None
    closures: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)


class SubGoal(BaseModel):
    id: str
    kind: Literal["route", "weather", "knowledge", "budget"]
    description: str
    tool: str
    args: dict[str, Any] = Field(default_factory=dict)
    status: Literal["pending", "done", "failed"] = "pending"
    result_key: str | None = None


class Weather(BaseModel):
    date: str
    condition: str
    temp_min_c: float | None = None
    temp_max_c: float | None = None
    rain_chance_pct: float | None = None
    travel_warning: str | None = None
    source: str


class DayPlan(BaseModel):
    day: int
    date: str | None = None
    title: str
    kind: Literal["travel", "stay", "return"]
    from_place: str
    to_place: str
    drive_hours: float = 0
    distance_km: float = 0
    stops: list[str] = Field(default_factory=list)
    stay: dict[str, Any] | None = None
    activities: list[dict[str, Any]] = Field(default_factory=list)
    meals: list[str] = Field(default_factory=list)
    weather: Weather | None = None
    est_cost_pkr: int = 0
    notes: list[str] = Field(default_factory=list)


class TradeOff(BaseModel):
    topic: str
    option_a: str
    option_b: str
    recommendation: str
    reason: str
    cost_difference_pkr: int | None = None


class Itinerary(BaseModel):
    title: str
    summary: str
    constraints: Constraints
    days: list[DayPlan]
    budget: dict[str, Any]
    total_est_cost_pkr: int
    trade_offs: list[TradeOff] = Field(default_factory=list)
    route_geometry: list[list[float]] = Field(default_factory=list)
    map_points: list[dict[str, Any]] = Field(default_factory=list)
    sources: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    is_estimate: bool = True
    disclaimer: str = "All costs are estimates. Musafir does not make bookings or payments."


class ValidationIssue(BaseModel):
    code: str
    severity: Literal["error", "warning"]
    message: str


class ValidationResult(BaseModel):
    valid: bool
    issues: list[ValidationIssue] = Field(default_factory=list)

    @property
    def errors(self) -> list[ValidationIssue]:
        return [i for i in self.issues if i.severity == "error"]


# ---------- API bodies ----------

class PlanRequest(BaseModel):
    goal: str = Field(..., min_length=3, max_length=2000,
                      examples=["5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays"])
    user_id: str = Field("demo", max_length=64)
    constraints: dict[str, Any] | None = Field(
        None, description="Optional structured fields from the form; they override what is parsed from the goal"
    )
    sync: bool = Field(False, description="Run to the next pause before returning (handy in Swagger)")


class ApproveRequest(BaseModel):
    action: Literal["approve", "reject"]
    feedback: str | None = Field(None, max_length=1000)
    sync: bool = False


class ReplanRequest(BaseModel):
    budget_pkr: int | None = Field(None, ge=0)
    days: int | None = Field(None, ge=1, le=30)
    travellers: int | None = Field(None, ge=1, le=20)
    start_date: str | None = None
    preferences: list[str] | None = None
    stay_tier: StayTier | None = None
    transport_mode: TransportMode | None = None
    road_closure: str | None = Field(None, description="e.g. 'babusar'")
    note: str | None = Field(None, max_length=500)
    sync: bool = False


class ClarifyRequest(BaseModel):
    answer: str = Field(..., min_length=1, max_length=1000)
    sync: bool = False


class PreferencesBody(BaseModel):
    user_id: str = "demo"
    preferences: dict[str, Any]
