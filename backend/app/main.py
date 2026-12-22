"""FastAPI entry point: trip planning, approval, replanning, memory and trace streaming."""
from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Path as PathParam, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sse_starlette.sse import EventSourceResponse

from app.agents.prompts import load_prompt
from app.auth import authorize
from app.auth import router as auth_router
from app.chat import router as chat_router
from app.config import BACKEND_DIR, get_settings
from app.memory.sqlite_store import ALLOWED_PREFS, get_store
from app.schemas import (TRIP_ID_PATTERN, USER_ID_PATTERN, ApproveRequest, ClarifyRequest, PlanRequest,
                         PreferencesBody, ReplanRequest)
from app.tools import TOOLS
from app.workflows.runner import Busy, NotFound, get_runner
from app.workflows.trace import bus

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

app = FastAPI(
    title="Musafir API",
    version="0.2.0",
    description="Agentic trip planner for domestic travel in Pakistan. "
    "All costs are estimates. Musafir never books or pays for anything.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(chat_router)


TripId = PathParam(..., pattern=TRIP_ID_PATTERN, description="trip id returned by POST /api/plan")
UserId = Query("demo", pattern=USER_ID_PATTERN)
OptUserId = Query(None, pattern=USER_ID_PATTERN)


@app.exception_handler(RequestValidationError)
async def readable_validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    """Turn pydantic errors into one plain sentence the frontend can show as is."""
    parts = []
    for e in exc.errors():
        where = ".".join(str(x) for x in e.get("loc", []) if x not in ("body", "query", "path"))
        msg = str(e.get("msg", "invalid value")).removeprefix("Value error, ")
        parts.append(f"{where}: {msg}" if where else msg)
    return JSONResponse(status_code=422, content={"detail": "; ".join(parts), "errors": jsonable(exc.errors())})


def jsonable(errors: list) -> list:
    return json.loads(json.dumps(errors, default=str))


def _view(tid: str) -> dict:
    try:
        return get_runner().view(tid)
    except NotFound:
        raise HTTPException(404, "trip not found")


def _check_owner(tid: str, user_id: str | None) -> None:
    if user_id is None:
        return
    trip = get_store().get_trip(tid)
    if trip and trip["user_id"] != user_id:
        raise HTTPException(404, "trip not found")


def _trip_owner(tid: str = TripId, authorization: str | None = Header(None)) -> None:
    """Guard for routes addressed by trip id."""
    if not get_settings().require_auth:
        return
    runner = get_runner()
    values = runner.graph.get_state(runner._config(tid)).values
    if not values:
        raise HTTPException(404, "trip not found")
    authorize(values.get("user_id", "demo"), authorization)


Owner = [Depends(_trip_owner)]
Auth = Header(None, alias="Authorization")


@app.get("/health")
def health() -> dict:
    s = get_settings()
    _, version, sha = load_prompt()
    return {
        "status": "ok",
        "llm": {
            "gemini": bool(s.gemini_api_key) and (s.llm_provider or "").strip().lower() != "groq",
            "groq": bool(s.groq_api_key),
            "provider": s.llm_provider,
            "mode": "llm" if s.has_llm else "rules (no keys set)",
        },
        "n8n": s.use_n8n,
        "prompt_version": version, "prompt_sha": sha,
    }


@app.get("/api/tools")
def list_tools() -> list[dict]:
    return [{"name": t.name, "description": t.description, "input_schema": t.args_schema.model_json_schema()} for t in TOOLS]


@app.post("/api/plan")
def start_plan(body: PlanRequest, direct: bool = Query(False), authorization: str | None = Auth) -> dict:
    authorize(body.user_id, authorization)
    s = get_settings()
    if s.use_n8n and s.n8n_trip_webhook and not direct:
        payload = body.model_dump(exclude_none=True)
        try:
            resp = httpx.post(
                s.n8n_trip_webhook,
                json=payload,
                timeout=max(s.http_timeout_seconds, 120.0),
            )
        except httpx.HTTPError as exc:
            raise HTTPException(502, f"n8n webhook unreachable: {exc}") from exc
        if resp.status_code >= 400:
            raise HTTPException(resp.status_code, resp.text or "n8n workflow failed")
        return resp.json()
    form = body.constraints.model_dump(exclude_none=True) if body.constraints else None
    tid = get_runner().start(body.goal, body.user_id, form or None, sync=body.sync)
    out = {"thread_id": tid, "stream_url": f"/api/plan/{tid}/stream", "state_url": f"/api/plan/{tid}"}
    if body.sync:
        out["state"] = _view(tid)
    return out


@app.get("/api/plan/{tid}", dependencies=Owner)
def get_plan(tid: str = TripId, user_id: str | None = OptUserId) -> dict:
    _check_owner(tid, user_id)
    return _view(tid)


@app.get("/api/plan/{tid}/trace", dependencies=Owner)
def get_trace(tid: str = TripId) -> list[dict]:
    _view(tid)
    return get_runner().trace(tid)


@app.get("/api/plan/{tid}/stream")
async def stream(request: Request, tid: str = TripId, since: int = Query(0, ge=0)):
    """Server-sent events of live trace entries. Ends when the run pauses or finishes."""
    runner = get_runner()
    if not runner.exists(tid) and not bus.since(tid, 0):
        # a run started a moment ago may not have checkpointed yet
        await asyncio.sleep(0.5)
        if not runner.exists(tid) and not bus.since(tid, 0):
            raise HTTPException(404, "trip not found")

    async def gen():
        seq = since
        idle = 0
        while True:
            if await request.is_disconnected():
                break
            events = bus.since(tid, seq)
            for ev in events:
                seq = ev["seq"] + 1
                yield {"event": ev["type"], "id": str(ev["seq"]), "data": json.dumps(ev, default=str)}
                if ev["type"] in ("paused", "run_end", "error") and ev["node"] == "runner":
                    return
            if not events:
                idle += 1
                view = runner.view(tid) if runner.exists(tid) else {"status": "running"}
                if view["status"] != "running" and idle > 4:
                    yield {"event": "status", "data": json.dumps({"status": view["status"]})}
                    return
            await asyncio.sleep(0.25)

    return EventSourceResponse(gen())


@app.post("/api/plan/{tid}/approve", dependencies=Owner)
def approve(body: ApproveRequest, tid: str = TripId) -> dict:
    try:
        get_runner().resume(tid, {"action": body.action, "feedback": body.feedback}, expect="approval", sync=body.sync)
    except NotFound:
        raise HTTPException(404, "trip not found")
    except Busy as exc:
        raise HTTPException(409, str(exc))
    return _view(tid)


@app.post("/api/plan/{tid}/clarify", dependencies=Owner)
def clarify(body: ClarifyRequest, tid: str = TripId) -> dict:
    try:
        get_runner().resume(tid, {"answer": body.answer}, expect="clarification", sync=body.sync)
    except NotFound:
        raise HTTPException(404, "trip not found")
    except Busy as exc:
        raise HTTPException(409, str(exc))
    return _view(tid)


@app.post("/api/plan/{tid}/replan", dependencies=Owner)
def replan(body: ReplanRequest, tid: str = TripId) -> dict:
    change = body.model_dump(exclude_none=True, exclude={"sync", "note"})
    if not change:
        raise HTTPException(422, "nothing to change")
    try:
        get_runner().change(tid, change, sync=body.sync)
    except NotFound:
        raise HTTPException(404, "trip not found")
    except Busy as exc:
        raise HTTPException(409, str(exc))
    return _view(tid)


@app.get("/api/memory/preferences")
def get_preferences(user_id: str = UserId, authorization: str | None = Auth) -> dict:
    authorize(user_id, authorization)
    return _preferences(user_id)


def _preferences(user_id: str) -> dict:
    return {"user_id": user_id, "preferences": get_store().get_preferences_detailed(user_id),
            "allowed_keys": sorted(ALLOWED_PREFS)}


@app.put("/api/memory/preferences")
def put_preferences(body: PreferencesBody, authorization: str | None = Auth) -> dict:
    authorize(body.user_id, authorization)
    try:
        get_store().set_preferences(body.user_id, body.preferences, source="user")
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    return _preferences(body.user_id)


@app.delete("/api/memory/preferences")
def delete_preferences(user_id: str = UserId, key: str | None = None, authorization: str | None = Auth) -> dict:
    authorize(user_id, authorization)
    if key is not None and key not in ALLOWED_PREFS:
        raise HTTPException(422, f"unknown preference key: {key}; allowed: {sorted(ALLOWED_PREFS)}")
    n = get_store().delete_preference(user_id, key)
    return {"deleted": n, **_preferences(user_id)}


@app.get("/api/trips")
def trips(user_id: str = UserId, authorization: str | None = Auth) -> list[dict]:
    authorize(user_id, authorization)
    return get_store().list_trips(user_id)


@app.get("/api/trips/{tid}")
def trip(tid: str = TripId, user_id: str = UserId, authorization: str | None = Auth) -> dict:
    authorize(user_id, authorization)
    t = get_store().get_trip(tid)
    if not t or t["user_id"] != user_id:
        raise HTTPException(404, "trip not found")
    return t


@app.delete("/api/trips/{tid}")
def delete_trip(tid: str = TripId, user_id: str = UserId, authorization: str | None = Auth) -> dict:
    authorize(user_id, authorization)
    n = get_store().delete_trip(tid, user_id)
    if not n:
        raise HTTPException(404, "trip not found")
    return {"deleted": n}


@app.get("/api/eval/results")
def eval_results(mode: str = Query("offline", pattern="^(offline|live)$")) -> dict:
    """Results of `python -m evaluation.run_eval` (offline) or `--mode live`."""
    results = BACKEND_DIR / "evaluation" / "results"
    path: Path = results / ("latest.json" if mode == "offline" else "live.json")
    modes = [m for m, f in (("offline", "latest.json"), ("live", "live.json")) if (results / f).exists()]
    if not path.exists():
        return {"available": False, "modes": modes, "message": f"No {mode} evaluation run yet."}
    return {"available": True, "modes": modes, **json.loads(path.read_text())}


# ---- the built frontend, when present, so one server serves the whole app (keep this last)
DIST = (BACKEND_DIR.parent / "frontend" / "dist").resolve()

if (DIST / "index.html").is_file():
    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404, "not found")
        file = (DIST / path).resolve()
        if path and file.is_file() and file.is_relative_to(DIST):
            return FileResponse(file)
        return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})
