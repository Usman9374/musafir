"""Plan a trip from the terminal.

  python -m app.cli "5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays"
  python -m app.cli "..." --budget 60000 --approve      # plan, cut the budget, replan, approve
  python -m app.cli "..." --closure babusar --days 4
"""
from __future__ import annotations

import argparse
import json

from app.workflows.runner import get_runner

C = {"tool_call": "\033[36m", "replan": "\033[33m", "validation": "\033[35m", "guardrail": "\033[31m",
     "provider_switch": "\033[31m", "recovery": "\033[33m", "human": "\033[32m", "plan": "\033[34m"}


def print_trace(events: list[dict], start: int = 0) -> int:
    for e in events[start:]:
        col = C.get(e["type"], "")
        print(f"{col}[{e['type']:>15}]\033[0m {e['node']:<17} {e['message'][:160]}")
    return len(events)


def print_plan(view: dict) -> None:
    it = view.get("itinerary")
    print(f"\nstatus: {view['status']}   stats: {view['stats']}")
    if view.get("message"):
        print(view["message"])
    if not it:
        if view.get("interrupt"):
            print(json.dumps(view["interrupt"], indent=2))
        return
    print(f"\n{it['title']}\n{it['summary']}\n")
    for d in it["days"]:
        w = d.get("weather") or {}
        wtxt = f"{w.get('condition')} {w.get('temp_min_c')}..{w.get('temp_max_c')}C" if w else "no weather data"
        print(f"Day {d['day']} {d['date']}  {d['title']}")
        print(f"   {d['from_place']} -> {d['to_place']}  drive {d['drive_hours']} h / {d['distance_km']} km   "
              f"est PKR {d['est_cost_pkr']:,}   [{wtxt}]")
        if d["activities"]:
            print("   activities: " + ", ".join(a["name"] for a in d["activities"]))
        for n in d["notes"]:
            print(f"   - {n}")
    print(f"\nTotal estimate: PKR {it['total_est_cost_pkr']:,} (budget PKR {it['constraints']['budget_pkr']:,})")
    for t in it["trade_offs"]:
        diff = f" ({t['cost_difference_pkr']:+,} PKR)" if t.get("cost_difference_pkr") is not None else ""
        print(f"  trade-off: {t['topic']}: {t['recommendation']}{diff} - {t['reason']}")
    for l in it["limitations"]:
        print(f"  limitation: {l}")
    v = view.get("validation") or {}
    print(f"valid: {v.get('valid')}  " + "; ".join(f"{i['severity']}: {i['message']}" for i in v.get("issues", [])))
    print(it["disclaimer"])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("goal")
    ap.add_argument("--user", default="cli")
    ap.add_argument("--budget", type=int)
    ap.add_argument("--days", type=int)
    ap.add_argument("--closure")
    ap.add_argument("--approve", action="store_true")
    a = ap.parse_args()
    r = get_runner()
    tid = r.start(a.goal, a.user, sync=True)
    seen = print_trace(r.trace(tid))
    view = r.view(tid)
    print_plan(view)
    change = {k: v for k, v in {"budget_pkr": a.budget, "days": a.days, "road_closure": a.closure}.items() if v}
    if change and view["status"] == "awaiting_approval":
        print(f"\n>>> replanning with {change}\n")
        r.change(tid, change, sync=True)
        seen = print_trace(r.trace(tid), seen)
        view = r.view(tid)
        print_plan(view)
    if a.approve and view["status"] == "awaiting_approval":
        r.resume(tid, {"action": "approve"}, expect="approval", sync=True)
        print_trace(r.trace(tid), seen)
        print(f"\nstatus: {r.view(tid)['status']}  (thread {tid})")


if __name__ == "__main__":
    main()
