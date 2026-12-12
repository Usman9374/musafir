"""Pydantic models shared by the agent and the API (the itinerary JSON contract)."""
from __future__ import annotations

import re

from datetime import date, timedelta
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

StayTier = Literal["budget", "standard", "comfort", "luxury"]
TransportMode = Literal["own_car", "hired_car", "bus", "flight"]
TIER_ORDER: list[str] = ["budget", "standard", "comfort", "luxury"]

# limits shared by the API checks and the frontend forms
MAX_BUDGET_PKR = 10_000_000
MAX_DAYS = 30
MAX_TRAVELLERS = 20
MAX_DESTINATIONS = 6
MAX_DATE_AHEAD_DAYS = 365
USER_ID_PATTERN = r"^[A-Za-z0-9_.-]{1,64}$"
TRIP_ID_PATTERN = r"^[A-Za-z0-9_-]{1,64}$"


def check_place(v: str, what: str = "place") -> str:
    v = " ".join(v.split())
    if not 2 <= len(v) <= 60:
        raise ValueError(f"{what} must be 2 to 60 characters")
    if not re.fullmatch(r"[A-Za-z][A-Za-z .'-]*", v):
        raise ValueError(f"{what} '{v}' should only contain letters, spaces, dots, dashes or apostrophes")
    return v


def check_start_date(v: str | None) -> str | None:
    if v in (None, ""):
        return None
    try:
        d = date.fromisoformat(v)
    except ValueError:
        raise ValueError("start_date must be a real date in YYYY-MM-DD format")
    today = date.today()
    if d < today:
        raise ValueError("start_date cannot be in the past")
    if d > today + timedelta(days=MAX_DATE_AHEAD_DAYS):
        raise ValueError(f"start_date must be within {MAX_DATE_AHEAD_DAYS} days from today")
    return d.isoformat()


def check_preferences(v: list[str] | None) -> list[str] | None:
    if v is None:
        return None
    out: list[str] = []
    for p in v:
        p = p.strip().lower()
        if not p:
            continue
        if len(p) > 30:
            raise ValueError("each preference must be 30 characters or less")
        if p not in out:
            out.append(p)
    if len(out) > 10:
        raise ValueError("at most 10 preferences")
    return out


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

class FormConstraints(BaseModel):
    """Structured fields from the New Trip form. Unknown keys are rejected."""
    model_config = ConfigDict(extra="forbid")

    origin: str | None = None
    destinations: list[str] | None = Field(None, max_length=MAX_DESTINATIONS)
    days: int | None = Field(None, ge=1, le=MAX_DAYS)
    budget_pkr: int | None = Field(None, ge=0, le=MAX_BUDGET_PKR)
    travellers: int | None = Field(None, ge=1, le=MAX_TRAVELLERS)
    start_date: str | None = None
    preferences: list[str] | None = None
    stay_tier: StayTier | None = None
    transport_mode: TransportMode | None = None

    @field_validator("origin")
    @classmethod
    def _origin(cls, v: str | None) -> str | None:
        return None if v in (None, "") else check_place(v, "origin")

    @field_validator("destinations")
    @classmethod
    def _dests(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return None
        out: list[str] = []
        for d in v:
            d = check_place(d, "destination")
            if d.lower() not in (x.lower() for x in out):
                out.append(d)
        return out

    @field_validator("start_date")
    @classmethod
    def _date(cls, v: str | None) -> str | None:
        return check_start_date(v)

    @field_validator("preferences")
    @classmethod
    def _prefs(cls, v: list[str] | None) -> list[str] | None:
        return check_preferences(v)


class PlanRequest(BaseModel):
    goal: str = Field(..., min_length=3, max_length=2000,
                      examples=["5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays"])
    user_id: str = Field("demo", pattern=USER_ID_PATTERN)
    constraints: FormConstraints | None = Field(
        None, description="Optional structured fields from the form; they override what is parsed from the goal"
    )
    sync: bool = Field(False, description="Run to the next pause before returning (handy in Swagger)")

    @field_validator("goal")
    @classmethod
    def _goal(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 3:
            raise ValueError("goal must have at least 3 characters")
        if not re.search(r"[A-Za-z]", v):
            raise ValueError("goal must describe the trip in words")
        return v


class ApproveRequest(BaseModel):
    action: Literal["approve", "reject"]
    feedback: str | None = Field(None, max_length=1000)
    sync: bool = False

    @field_validator("feedback")
    @classmethod
    def _feedback(cls, v: str | None) -> str | None:
        return (v or "").strip() or None


class ReplanRequest(BaseModel):
    budget_pkr: int | None = Field(None, ge=0, le=MAX_BUDGET_PKR)
    days: int | None = Field(None, ge=1, le=MAX_DAYS)
    travellers: int | None = Field(None, ge=1, le=MAX_TRAVELLERS)
    start_date: str | None = None
    preferences: list[str] | None = None
    stay_tier: StayTier | None = None
    transport_mode: TransportMode | None = None
    road_closure: str | None = Field(None, description="e.g. 'babusar'")
    note: str | None = Field(None, max_length=500)
    sync: bool = False

    @field_validator("start_date")
    @classmethod
    def _date(cls, v: str | None) -> str | None:
        return check_start_date(v)

    @field_validator("preferences")
    @classmethod
    def _prefs(cls, v: list[str] | None) -> list[str] | None:
        return check_preferences(v)

    @field_validator("road_closure")
    @classmethod
    def _closure(cls, v: str | None) -> str | None:
        return None if v in (None, "") else check_place(v, "road_closure")


class ClarifyRequest(BaseModel):
    answer: str = Field(..., min_length=1, max_length=1000)
    sync: bool = False

    @field_validator("answer")
    @classmethod
    def _answer(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("answer cannot be blank")
        return v


class PreferencesBody(BaseModel):
    user_id: str = Field("demo", pattern=USER_ID_PATTERN)
    preferences: dict[str, Any] = Field(..., min_length=1)
