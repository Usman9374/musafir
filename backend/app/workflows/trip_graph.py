"""LangGraph workflow: guard -> parse -> memory -> decompose -> act (ReAct loop) -> draft -> validate
-> (replan -> act)* -> approval (interrupt) -> finalize.

Conditional branches: clarification when required fields are missing; valid vs
invalid after validation; approve / reject / change after the human review.
Recovery: tool retries with backoff, cached fallbacks, step and replan limits
with a best partial plan.
"""
from __future__ import annotations

import logging
import operator
import re
import time
from typing import Annotated, Any, TypedDict

import httpx
from langchain_core.runnables import RunnableConfig
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt

from app.agents import planner
from app.agents.guardrails import booking_note, check_input, scrub_output
from app.agents.prompts import load_prompt
from app.agents.validator import validate as validate_itinerary
from app.config import get_settings
from app.memory.sqlite_store import clean_preference, get_store
from app.schemas import Constraints
from app.tools import TOOLS_BY_NAME
from app.tools.common import ToolError
from app.tools.hotels import add_hotels
from app.tools.route import geocode
from app.workflows.trace import event, llm_events

log = logging.getLogger("musafir.graph")


class TripState(TypedDict, total=False):
    goal: str
    user_id: str
    form_constraints: dict | None
    prompt_version: str
    guard: dict
    flags: list[str]
    constraints: dict
    requested: dict
    explicit_fields: list[str]
    missing: list[str]
    unknown_places: list[str]
    clarify_rounds: int
    memory: dict
    sub_goals: list[dict]
    observations: dict
    leg_splits: dict
    allow_long_drives: bool
    drop_paid_activities: bool
    at_floor: bool
    itinerary: dict
    validation: dict
    step_count: int
    total_steps: int
    retry_count: int
    replan_count: int
    replan_tried: list[str]
    replan_reason: str | None
    replan_history: list[dict]
    pending_change: dict | None
    partial: bool
    approval: dict
    status: str
    final_message: str
    limitations: list[str]
    llm_calls: int
    version: int
    trace: Annotated[list[dict], operator.add]


def _tid(config: RunnableConfig) -> str | None:
    return (config.get("configurable") or {}).get("thread_id")


# ------------------------------------------------------------------ nodes

def entry(state: TripState) -> str:
    if state.get("pending_change") and state.get("constraints"):
        return "apply_changes"
    return "guard_input"


def guard_input(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    _, version, sha = load_prompt()
    evs = [event(tid, "run_start", "guard_input", "new trip request", goal=state["goal"][:300],
                 prompt_version=version, prompt_sha=sha)]
    g = check_input(state["goal"])
    if not g.allowed:
        evs.append(event(tid, "guardrail", "guard_input", f"refused: {g.category}", category=g.category, matched=g.matched))
        return {"guard": g.__dict__, "status": "refused", "final_message": g.message, "trace": evs,
                "prompt_version": version}
    evs.append(event(tid, "guardrail", "guard_input", "input passed checks", flags=g.flags))
    return {"guard": g.__dict__, "flags": g.flags, "prompt_version": version, "trace": evs, "status": "running",
            "clarify_rounds": state.get("clarify_rounds", 0), "llm_calls": state.get("llm_calls", 0)}


def after_guard(state: TripState) -> str:
    return END if state.get("status") == "refused" else "parse_goal"


def parse_goal(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    t0 = time.perf_counter()
    c, meta = planner.parse_goal(state["goal"])
    evs = llm_events(tid, "parse_goal", meta)
    if not meta.get("in_scope", True) and not c.destinations:
        msg = "Musafir only plans domestic trips inside Pakistan. Tell me a destination in Pakistan, your days and budget."
        evs.append(event(tid, "guardrail", "parse_goal", "LLM marked the request out of scope"))
        return {"status": "refused", "final_message": msg, "trace": evs,
                "llm_calls": state.get("llm_calls", 0) + (meta["provider"] != "rules")}
    data = c.model_dump()
    for k, v in (state.get("form_constraints") or {}).items():
        if k in data and v not in (None, "", []):
            data[k] = v
    closed_notes = planner.drop_closed_destinations(data)
    explicit = [k for k, v in data.items() if v not in (None, "", [], 1) or (k == "travellers" and v != 1)]
    if "travellers" not in explicit and (
        "travellers" in (state.get("form_constraints") or {})
        or re.search(r"\b(\d+\s*(?:people|persons?|travell?ers?|adults?|friends|of us|pax|members)|solo)\b", state["goal"], re.I)
    ):
        explicit.append("travellers")
    unknown = []
    for d in list(data["destinations"]):
        try:
            geocode(d)
        except ToolError:
            unknown.append(d)
            data["destinations"].remove(d)
    if data.get("origin"):
        try:
            geocode(data["origin"])
        except ToolError:
            unknown.insert(0, data["origin"])
            data["origin"] = None
    for n in closed_notes:
        evs.append(event(tid, "guardrail", "parse_goal", n))
    evs.append(event(tid, "node", "parse_goal", "constraints extracted", constraints=data, unknown_places=unknown,
                     latency_ms=int((time.perf_counter() - t0) * 1000)))
    return {"constraints": data, "explicit_fields": explicit, "unknown_places": unknown, "trace": evs,
            "llm_calls": state.get("llm_calls", 0) + (meta["provider"] != "rules")}


def after_parse(state: TripState) -> str:
    return END if state.get("status") == "refused" else "load_memory"


def load_memory(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    prefs = get_store().get_preferences(state.get("user_id", "demo"))
    c, missing = planner.fill_defaults(
        Constraints(**state["constraints"]),
        prefs,
        explicit=set(state.get("explicit_fields") or []),
    )
    evs = [event(tid, "memory", "load_memory", f"loaded {len(prefs)} saved preference(s)", preferences=prefs,
                 assumptions=c.assumptions, missing=missing)]
    data = c.model_dump()
    return {"memory": prefs, "constraints": data, "requested": data, "missing": missing, "trace": evs}


def after_memory(state: TripState) -> str:
    return "ask_clarification" if state.get("missing") or state.get("unknown_places") else "decompose"


def ask_clarification(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    rounds = state.get("clarify_rounds", 0)
    questions = planner.clarification_questions(state.get("missing", []), state.get("unknown_places"))
    if rounds >= 3:
        return {"status": "needs_clarification", "final_message": " ".join(questions),
                "trace": [event(tid, "node", "ask_clarification", "gave up after 3 rounds of questions")]}
    answer = interrupt({"type": "clarification", "questions": questions, "missing": state.get("missing", [])})
    text = answer.get("answer", "") if isinstance(answer, dict) else str(answer)
    g = check_input(text) if text else None
    if g and not g.allowed and g.category not in ("out_of_scope",):
        return {"status": "refused", "final_message": g.message,
                "trace": [event(tid, "guardrail", "ask_clarification", f"refused answer: {g.category}")]}
    goal, unknown = state["goal"], state.get("unknown_places") or []
    reply = _read_answer(text, state.get("missing") or [])
    if len(unknown) == 1 and re.fullmatch(r"[A-Za-z][A-Za-z .'-]{2,59}", text.strip()):
        # the answer to "couldn't find X" is the corrected name
        goal, reply = re.sub(re.escape(unknown[0]), text.strip(), goal, flags=re.I), ""
    return {"goal": f"{goal}. {reply}" if reply else goal, "clarify_rounds": rounds + 1,
            "trace": [event(tid, "human", "ask_clarification", "user answered", questions=questions, answer=text[:300])]}


def _read_answer(text: str, missing: list[str]) -> str:
    """People answer "3" or "3, 50000". Label bare numbers with the field that was asked for."""
    out = text
    if "days" in missing and not re.search(r"\d+\s*-?\s*(?:days?|din|nights?)\b", text, re.I):
        out = re.sub(r"(?<![\d,.])([1-9]|[12]\d|30)(?![\d,.]*\d)(?!\s*(?:k|lac|lakh|people|persons))", r"\1 days", out, count=1, flags=re.I)
    return out


def after_clarify(state: TripState) -> str:
    return END if state.get("status") in ("refused", "needs_clarification") else "parse_goal"


def decompose(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    c = Constraints(**state["constraints"])
    goals = planner.build_sub_goals(c)
    closures = planner.active_closures(c)
    evs = [event(tid, "plan", "decompose", f"goal broken into {len(goals)} sub-goals",
                 sub_goals=[{"id": g["id"], "description": g["description"], "tool": g["tool"]} for g in goals],
                 closures=closures)]
    if set(closures) - set(c.closures):
        evs.append(event(tid, "plan", "decompose", "seasonal closures applied for the travel month",
                         seasonal=sorted(set(closures) - set(c.closures))))
    return {"sub_goals": goals, "observations": {}, "leg_splits": {}, "step_count": 0, "total_steps": 0,
            "retry_count": 0, "replan_count": 0, "replan_tried": [], "replan_history": [], "limitations": [],
            "allow_long_drives": False, "drop_paid_activities": False, "at_floor": False, "partial": False, "trace": evs,
            "version": state.get("version", 0)}


def _run_tool(name: str, args: dict) -> tuple[dict | None, int, str | None]:
    """Call a tool with retries and backoff. Returns (result, retries_used, error)."""
    tool = TOOLS_BY_NAME[name]
    retries = get_settings().max_tool_retries
    last = None
    for attempt in range(retries + 1):
        try:
            return tool.invoke(args), attempt, None
        except Exception as exc:  # validation errors, outages, bad input
            last = f"{type(exc).__name__}: {str(exc)[:200]}"
            if attempt < retries:
                time.sleep(0.4 * (2**attempt))
    return None, retries, last


def act(state: TripState, config: RunnableConfig) -> dict:
    """One ReAct step: choose a tool (LLM or rules), run it, observe, update the plan."""
    tid = _tid(config)
    s = get_settings()
    goals = [dict(g) for g in state["sub_goals"]]
    obs = dict(state.get("observations", {}))
    evs: list[dict] = []
    limitations = list(state.get("limitations", []))
    step = state.get("step_count", 0)
    llm_calls = state.get("llm_calls", 0)

    limit = planner.step_limit(state)
    if step >= limit:
        # out of steps: skip what's left except the budget, which the plan can't do without
        for g in goals:
            if g["status"] == "pending" and g["kind"] != "budget":
                g["status"] = "failed"
                limitations.append(f"Step limit reached; skipped: {g['description']}.")
        evs.append(event(tid, "limit", "act", f"step limit {limit} reached"))
        state = {**state, "sub_goals": goals}
    choice, args, meta = planner.choose_next_tool({**state, "sub_goals": goals, "observations": obs})
    if not meta.get("skipped"):
        evs += llm_events(tid, "act", meta)
    llm_calls += meta.get("provider", "rules") != "rules"
    if meta.get("llm_tool"):
        evs.append(event(tid, "thought", "act",
                         f"LLM chose {meta['llm_tool']}" + ("" if meta.get("accepted") else f" - {meta.get('rejected_reason')}"),
                         llm_tool=meta.get("llm_tool"), llm_args=meta.get("llm_args"), accepted=meta.get("accepted"),
                         thought=meta.get("thought")))
    t0 = time.perf_counter()
    result, retries, err = _run_tool(choice["tool"], args)
    ms = int((time.perf_counter() - t0) * 1000)
    if retries:
        evs.append(event(tid, "retry", "act", f"{choice['tool']} needed {retries} retr{'y' if retries == 1 else 'ies'}",
                         tool=choice["tool"], error=err))
    for g in goals:
        if g["id"] == choice["id"]:
            g["status"] = "done" if result is not None else "failed"
    if result is None:
        obs[choice["id"]] = {"error": err, "source": "unavailable"}
        limitations.append(f"{choice['description']} failed ({err}); continuing without it.")
        evs.append(event(tid, "tool_error", "act", f"{choice['tool']} failed, continuing with a flagged limitation",
                         tool=choice["tool"], args=args, error=err, latency_ms=ms))
    else:
        obs[choice["id"]] = result
        evs.append(event(tid, "tool_call", "act", _tool_summary(choice["tool"], result), tool=choice["tool"],
                         sub_goal=choice["id"], args=args, output=_slim(result), latency_ms=ms,
                         source=result.get("source"), step=step + 1))
        if result.get("source") == "fallback":
            evs.append(event(tid, "recovery", "act", "live API unavailable, used the cached fallback (flagged)",
                             tool=choice["tool"]))
    upd = planner.after_observation({**state, "sub_goals": goals, "observations": obs}, choice, result or {})
    if upd.get("sub_goals"):
        goals = upd["sub_goals"]
        evs.append(event(tid, "plan", "act", upd.get("_note", "plan updated"),
                         added=[g["id"] for g in goals if g["status"] == "pending" and g["kind"] == "route"]))
    return {"sub_goals": goals, "observations": obs, "leg_splits": upd.get("leg_splits", state.get("leg_splits", {})),
            "step_count": step + 1, "total_steps": state.get("total_steps", 0) + 1,
            "retry_count": state.get("retry_count", 0) + retries, "limitations": limitations,
            "llm_calls": llm_calls, "trace": evs}


def after_act(state: TripState) -> str:
    pending = [g for g in state["sub_goals"] if g["status"] == "pending"]
    if not pending:
        return "draft_itinerary"
    if state.get("step_count", 0) >= planner.step_limit(state) and not any(g["kind"] == "budget" for g in pending):
        return "draft_itinerary"
    return "act"


def draft_itinerary(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    itin = planner.build_itinerary(state)
    tos, calls = planner.trade_offs(state, itin)
    itin["trade_offs"] = tos
    evs = [event(tid, "tool_call", "draft_itinerary", f"priced {len(calls)} alternative(s) for trade-offs",
                 tool="estimate_budget", calls=calls)] if calls else []
    itin, meta = planner.enrich_with_llm(itin, state)
    evs += llm_events(tid, "draft_itinerary", meta)
    if "booking_requested" in (state.get("flags") or []):
        itin["limitations"].append(booking_note())
    itin["summary"] = scrub_output(itin["summary"])
    add_hotels(itin)
    evs.append(event(tid, "node", "draft_itinerary", f"drafted {len(itin['days'])} days, estimate PKR {itin['total_est_cost_pkr']:,}",
                     total=itin["total_est_cost_pkr"], days=len(itin["days"])))
    return {"itinerary": itin, "trace": evs, "llm_calls": state.get("llm_calls", 0) + (meta["provider"] != "rules")}


def validate(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    v = validate_itinerary(state["itinerary"], state)
    errs = [i for i in v["issues"] if i["severity"] == "error"]
    msg = "plan is valid" if v["valid"] else f"{len(errs)} problem(s): " + "; ".join(e["message"] for e in errs)[:300]
    return {"validation": v, "trace": [event(tid, "validation", "validate", msg, valid=v["valid"], issues=v["issues"])]}


def after_validate(state: TripState) -> str:
    if state["validation"]["valid"]:
        return "request_approval"
    if state.get("replan_count", 0) >= get_settings().max_replans:
        return "best_partial"
    return "replan"


def replan(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    errors = [i for i in state["validation"]["issues"] if i["severity"] == "error"]
    choice = planner.choose_replan(state, errors)
    if not choice:
        return {"partial": True, "trace": [event(tid, "replan", "replan", "no change can satisfy the constraints; returning the best partial plan")]}
    upd: dict[str, Any] = {}
    c = dict(state["constraints"])
    for k, v in choice["change"].items():
        if k in ("allow_long_drives", "drop_paid_activities", "at_floor"):
            upd[k] = v
        else:
            c[k] = v
    upd.update(_rebuild_goals(state, c, choice["rerun"]))
    history = list(state.get("replan_history", [])) + [{"n": state.get("replan_count", 0) + 1, "strategy": choice["name"],
                                                         "reason": choice["reason"], "trigger": "validation"}]
    ev = event(tid, "replan", "replan", choice["reason"], strategy=choice["name"], options=choice.get("options"),
               rerun=choice["rerun"], replan=state.get("replan_count", 0) + 1)
    return {**upd, "constraints": c, "replan_count": state.get("replan_count", 0) + 1,
            "replan_tried": list(state.get("replan_tried", [])) + [choice["name"]], "replan_reason": choice["reason"],
            "replan_history": history, "step_count": 0, "trace": [ev]}


def after_replan(state: TripState) -> str:
    return "best_partial" if state.get("partial") else "act"


def _rebuild_goals(state: TripState, new_c: dict, rerun: list[str]) -> dict:
    c = Constraints(**new_c)
    goals = planner.build_sub_goals(c)
    obs = dict(state.get("observations", {}))
    splits = dict(state.get("leg_splits", {}))
    if "route" in rerun:
        for k in [k for k in obs if k.startswith("route:")]:
            obs.pop(k)
        splits = {}
    else:
        # keep split legs that were already fetched
        extra = []
        for leg_id, stop in splits.items():
            a, b = leg_id[6:].split(">")
            for x, y in ((a, stop), (stop, b)):
                rid = planner.route_id(x, y)
                extra.append({"id": rid, "kind": "route", "tool": "get_route", "description": f"Split leg {x} -> {y}",
                              "args": {"origin": x.title(), "destination": y.title(), "closures": planner.active_closures(c),
                                       "travel_date": c.start_date}, "status": "pending"})
        goals = [g for g in goals if g["id"] != "budget"] + extra + [g for g in goals if g["id"] == "budget"]
    for g in goals:
        if g["kind"] not in rerun and g["id"] in obs and obs[g["id"]].get("source") != "unavailable":
            g["status"] = "done"
        else:
            obs.pop(g["id"], None)
    return {"sub_goals": goals, "observations": obs, "leg_splits": splits}


def best_partial(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    errors = [i for i in state["validation"]["issues"] if i["severity"] == "error"]
    why = planner.infeasible_explanation(state, errors)
    itin = dict(state["itinerary"])
    itin["limitations"] = [why] + list(itin.get("limitations", []))
    itin["partial"] = True
    return {"itinerary": itin, "partial": True,
            "trace": [event(tid, "limit", "best_partial", f"best partial plan after {state.get('replan_count', 0)} replan(s): {why}"[:400])]}


def request_approval(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    version = state.get("version", 0) + 1
    store = get_store()
    itin = state["itinerary"]
    store.upsert_trip(tid or "local", state.get("user_id", "demo"), state["goal"], "awaiting_approval", itin["title"],
                      itin["total_est_cost_pkr"])
    store.add_version(tid or "local", state["constraints"], itin, state.get("replan_reason") or "initial plan", approved=False)
    return {"version": version, "status": "awaiting_approval",
            "trace": [event(tid, "approval", "request_approval",
                            "waiting for the user to approve" + (" (partial plan)" if state.get("partial") else ""),
                            valid=state["validation"]["valid"], partial=state.get("partial", False), version=version)]}


def human_approval(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    decision = interrupt({"type": "approval", "valid": state["validation"]["valid"], "partial": state.get("partial", False),
                          "total_est_cost_pkr": state["itinerary"]["total_est_cost_pkr"],
                          "budget_pkr": state["constraints"].get("budget_pkr"),
                          "issues": state["validation"]["issues"]})
    decision = decision if isinstance(decision, dict) else {"action": str(decision)}
    action = decision.get("action")
    if action == "approve":
        return {"approval": {"approved": True, "feedback": decision.get("feedback")},
                "trace": [event(tid, "human", "human_approval", "user approved the plan")]}
    if action == "change":
        change = decision.get("changes") or {}
        return {"approval": {"approved": False, "changes": change}, "pending_change": change,
                "trace": [event(tid, "human", "human_approval", "user changed constraints", changes=change)]}
    feedback = decision.get("feedback") or ""
    change, summary = planner.apply_feedback(Constraints(**state["constraints"]), feedback)
    if change:
        return {"approval": {"approved": False, "feedback": feedback}, "pending_change": change,
                "trace": [event(tid, "human", "human_approval", f"user rejected with changes: {summary}", feedback=feedback)]}
    return {"approval": {"approved": False, "feedback": feedback}, "status": "rejected",
            "final_message": "Plan rejected. Send new constraints (budget, days, stays, closures) to replan.",
            "trace": [event(tid, "human", "human_approval", "user rejected the plan", feedback=feedback)]}


def after_approval(state: TripState) -> str:
    if state.get("approval", {}).get("approved"):
        return "finalize"
    if state.get("pending_change"):
        return "apply_changes"
    return END


def apply_changes(state: TripState, config: RunnableConfig) -> dict:
    """Dynamic replanning: update constraints, re-run only the affected tools, revalidate."""
    tid = _tid(config)
    change = dict(state.get("pending_change") or {})
    requested = dict(state.get("requested") or state["constraints"])
    closure = change.pop("road_closure", None)
    if closure:
        change["closures"] = sorted(set(requested.get("closures", [])) | {closure.lower()})
    for k, v in change.items():
        if k in requested and v is not None:
            requested[k] = v
    old = state["constraints"]
    diff = {k: v for k, v in requested.items() if old.get(k) != v}
    rerun = planner.affected_kinds(diff, old)
    c = Constraints(**requested).model_dump()
    upd = _rebuild_goals({**state, "leg_splits": state.get("leg_splits", {})}, c, rerun)
    reason = "user change: " + ", ".join(f"{k} -> {v}" for k, v in change.items())
    history = list(state.get("replan_history", [])) + [{"n": len(state.get("replan_history", [])) + 1,
                                                         "strategy": "user_change", "reason": reason, "trigger": "user"}]
    ev = event(tid, "replan", "apply_changes", f"{reason}; re-running {', '.join(rerun)}", changes=change, rerun=rerun)
    return {**upd, "constraints": c, "requested": c, "pending_change": None, "replan_count": 0, "replan_tried": [],
            "step_count": 0, "allow_long_drives": False, "drop_paid_activities": False, "at_floor": False, "partial": False,
            "replan_reason": reason, "replan_history": history, "status": "running", "limitations": [], "trace": [ev]}


def finalize(state: TripState, config: RunnableConfig) -> dict:
    tid = _tid(config)
    store = get_store()
    user = state.get("user_id", "demo")
    itin = state["itinerary"]
    store.upsert_trip(tid or "local", user, state["goal"], "approved", itin["title"], itin["total_est_cost_pkr"])
    v = store.add_version(tid or "local", state["constraints"], itin, "approved by user", approved=True)
    # memory policy: only remember what the user stated themselves and then approved
    explicit = set(state.get("explicit_fields") or [])
    c = state["requested"]
    prefs = {}
    if "stay_tier" in explicit:
        prefs["stay_tier"] = c["stay_tier"]
    if "transport_mode" in explicit:
        prefs["transport_mode"] = c["transport_mode"]
    if "travellers" in explicit:
        prefs["travellers"] = c["travellers"]
    if "origin" in explicit:
        prefs["home_city"] = c["origin"]
    if c.get("preferences"):
        prefs["interests"] = c["preferences"]
    # keep only values that pass the memory checks, so a messy value never blocks the approval
    ok = {}
    for k, val in prefs.items():
        try:
            ok[k] = clean_preference(k, val)
        except ValueError:
            log.warning("not saving preference %s=%r: failed check", k, val)
    prefs = ok
    if prefs:
        store.set_preferences(user, prefs, source="approved_trip")
    evs = [event(tid, "node", "finalize", f"trip saved (version {v})", saved_preferences=prefs)]
    s = get_settings()
    if s.n8n_notify_webhook:
        payload = {
            "thread_id": tid or "local",
            "user_id": user,
            "title": itin.get("title"),
            "summary": itin.get("summary"),
            "total_estimate_pkr": itin.get("total_est_cost_pkr"),
            "days": len(itin.get("days") or []),
            "is_estimate": True,
            "disclaimer": itin.get("disclaimer", "All costs are estimates. Musafir does not make bookings or payments."),
        }
        try:
            resp = httpx.post(s.n8n_notify_webhook, json=payload, timeout=min(s.http_timeout_seconds, 5.0))
            resp.raise_for_status()
            evs.append(event(tid, "n8n_notify", "finalize", "notified n8n approval webhook", ok=True, status_code=resp.status_code))
        except Exception as exc:
            log.warning("n8n notify webhook failed for %s: %s", tid, exc)
            evs.append(event(tid, "n8n_notify", "finalize", f"n8n notify failed (ignored): {type(exc).__name__}", ok=False, error=str(exc)[:160]))
    evs.append(event(tid, "run_end", "finalize", "done", status="approved"))
    return {"status": "approved", "final_message": "Plan approved and saved. Remember: costs are estimates, nothing was booked.",
            "trace": evs}


# ------------------------------------------------------------------ helpers

def _tool_summary(tool: str, r: dict) -> str:
    if tool == "get_route":
        if r.get("error"):
            return f"route unavailable: {r['error'][:80]}"
        o, d = (r.get("origin") or {}).get("name"), (r.get("destination") or {}).get("name")
        via = f" via {', '.join(r['via'])}" if r.get("via") else ""
        return f"{o} -> {d}{via}: {r['distance_km']} km, ~{r['duration_hours']} h ({r['source']})"
    if tool == "get_weather":
        warn = sum(1 for d in r["days"] if d["travel_warning"])
        return f"{r['location']['name']}: {len(r['days'])} days, {warn} with warnings ({r['source']})"
    if tool == "estimate_budget":
        return f"estimate PKR {r['total_pkr']:,} ({r['inputs']['stay_tier']} stays, {r['inputs']['transport_mode']})"
    if tool == "search_travel_knowledge":
        return f"{len(r['results'])} guide chunks from {', '.join(r['sources'])}"
    return tool


def _slim(r: dict) -> dict:
    out = {k: v for k, v in r.items() if k != "geometry"}
    if "results" in out:
        out["results"] = [{**x, "text": x["text"][:300]} for x in out["results"]]
    if "geometry" in r:
        out["geometry_points"] = len(r["geometry"])
    return out


# ------------------------------------------------------------------ graph

def build_graph(checkpointer=None):
    g = StateGraph(TripState)
    for name, fn in [("guard_input", guard_input), ("parse_goal", parse_goal), ("load_memory", load_memory),
                     ("ask_clarification", ask_clarification), ("decompose", decompose), ("act", act),
                     ("draft_itinerary", draft_itinerary), ("validate", validate), ("replan", replan),
                     ("best_partial", best_partial), ("request_approval", request_approval),
                     ("human_approval", human_approval), ("apply_changes", apply_changes), ("finalize", finalize)]:
        g.add_node(name, fn)
    g.add_conditional_edges(START, entry, ["guard_input", "apply_changes"])
    g.add_conditional_edges("guard_input", after_guard, ["parse_goal", END])
    g.add_conditional_edges("parse_goal", after_parse, ["load_memory", END])
    g.add_conditional_edges("load_memory", after_memory, ["ask_clarification", "decompose"])
    g.add_conditional_edges("ask_clarification", after_clarify, ["parse_goal", END])
    g.add_edge("decompose", "act")
    g.add_conditional_edges("act", after_act, ["act", "draft_itinerary"])
    g.add_edge("draft_itinerary", "validate")
    g.add_conditional_edges("validate", after_validate, ["request_approval", "replan", "best_partial"])
    g.add_conditional_edges("replan", after_replan, ["act", "best_partial"])
    g.add_edge("best_partial", "request_approval")
    g.add_edge("request_approval", "human_approval")
    g.add_conditional_edges("human_approval", after_approval, ["finalize", "apply_changes", END])
    g.add_edge("apply_changes", "act")
    g.add_edge("finalize", END)
    return g.compile(checkpointer=checkpointer)
