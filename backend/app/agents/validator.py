"""Code-level checks on a drafted itinerary. No LLM: these are hard rules."""
from __future__ import annotations

from app.agents.planner import HARD_DRIVE_HOURS, SOFT_DRIVE_HOURS, active_closures
from app.schemas import Constraints
from app.tools.budget import ACTIVITIES
from app.tools.route import CLOSABLE_POINTS


def validate(itin: dict, state: dict) -> dict:
    c = Constraints(**state["constraints"])
    obs = state["observations"]
    issues: list[dict] = []

    def add(code: str, sev: str, msg: str) -> None:
        issues.append({"code": code, "severity": sev, "message": msg})

    days = itin.get("days", [])
    # 1. days match
    if len(days) > (c.days or 0):
        add("too_few_days", "error", f"The plan needs {len(days)} days but only {c.days} are available.")
    elif len(days) < (c.days or 0):
        add("days_mismatch", "error", f"The plan has {len(days)} days, expected {c.days}.")
    has_time_there = any(d["kind"] == "stay" or d.get("arrival_free_time") for d in days)
    if c.days and c.days > 1 and not has_time_there and len(c.destinations) >= 1:
        add("no_destination_day", "error", "There is no full day at the destination; the whole trip is driving.")

    # 2. budget
    total = itin.get("total_est_cost_pkr", 0)
    if c.budget_pkr is not None and total > c.budget_pkr:
        add("over_budget", "error", f"Estimated PKR {total:,} is over the PKR {c.budget_pkr:,} budget by PKR {total - c.budget_pkr:,}.")
    elif c.budget_pkr and total > 0.95 * c.budget_pkr:
        add("tight_budget", "warning", f"Estimate PKR {total:,} uses over 95% of the budget; little room for surprises.")
    if sum(d["est_cost_pkr"] for d in days) != total and total:
        add("cost_mismatch", "error", "Daily costs don't add up to the total.")

    # 3. drive hours
    for d in days:
        if d["drive_hours"] > HARD_DRIVE_HOURS:
            add("drive_too_long", "error", f"Day {d['day']} has {d['drive_hours']} h of driving (limit {HARD_DRIVE_HOURS:.0f} h).")
        elif d["drive_hours"] > SOFT_DRIVE_HOURS:
            add("long_drive", "warning", f"Day {d['day']} has {d['drive_hours']} h of driving; start at dawn.")

    # 4. closures and weather conflicts
    closed = active_closures(c)
    for rid, r in obs.items():
        if not rid.startswith("route:"):
            continue
        if r.get("blocked_by"):
            add("route_blocked", "error", f"{rid[6:]} is blocked by {', '.join(r['blocked_by'])} with no detour.")
        for key in closed:
            label = CLOSABLE_POINTS.get(key, {}).get("label")
            if label and label in (r.get("crosses") or []):
                add("closure_conflict", "error", f"Route {rid[6:]} crosses {label}, which is closed.")
    for d in days:
        w = d.get("weather")
        if w and w.get("travel_warning") and d["kind"] != "stay":
            add("weather_travel_day", "warning", f"Day {d['day']} is a travel day with a weather warning: {w['travel_warning']}.")

    # 5. grounding: every figure must trace back to a tool result
    budget = obs.get("budget")
    if not budget or not budget.get("is_estimate"):
        add("ungrounded", "error", "No cost estimate from the budget tool.")
    else:
        priced = {i["label"] for i in budget.get("line_items", []) if i["category"] == "activities"}
        for d in days:
            for a in d.get("activities", []):
                if a.get("key") and ACTIVITIES[a["key"]]["label"] not in priced:
                    add("ungrounded", "error", f"Day {d['day']} activity '{a['name']}' is not in the cost estimate.")
        if total != budget.get("total_pkr"):
            add("ungrounded", "error", "Itinerary total differs from the budget tool total.")
    for d in days:
        if d["drive_hours"] and d.get("route_id"):
            r = obs.get(d["route_id"])
            if not r:
                add("ungrounded", "error", f"Day {d['day']} drive has no route data.")
            elif abs(r.get("duration_hours", 0) * (2 if c.days == 1 else 1) - d["drive_hours"]) > 0.11:
                add("ungrounded", "error", f"Day {d['day']} drive time doesn't match the route tool.")
        if d.get("weather") and not d["weather"].get("source"):
            add("ungrounded", "error", f"Day {d['day']} weather has no source.")
    if not itin.get("is_estimate"):
        add("not_marked_estimate", "error", "Costs must be marked as estimates.")

    errors = [i for i in issues if i["severity"] == "error"]
    return {"valid": not errors, "issues": issues}
