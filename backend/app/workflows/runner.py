"""Runs trip graphs in background threads, with a SQLite checkpointer per trip thread."""
from __future__ import annotations

import logging
import sqlite3
import threading
import uuid
from typing import Any

from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.types import Command

from app.config import get_settings
from app.workflows.trace import bus, event
from app.workflows.trip_graph import build_graph

log = logging.getLogger("musafir.runner")


class Busy(RuntimeError):
    pass


class NotFound(KeyError):
    pass


class TripRunner:
    def __init__(self, db_path: str | None = None):
        path = db_path or str(get_settings().data_dir / "checkpoints.db")
        self._conn = sqlite3.connect(path, check_same_thread=False)
        self.saver = SqliteSaver(self._conn)
        self.graph = build_graph(self.saver)
        self._running: set[str] = set()
        self._lock = threading.Lock()

    def _config(self, tid: str) -> dict:
        return {"configurable": {"thread_id": tid}, "recursion_limit": 120}

    def _launch(self, tid: str, payload: Any, sync: bool) -> None:
        if not bus.since(tid, 0):
            # after a restart the live bus is empty: reload the saved trace so new events keep counting up
            saved = (self.graph.get_state(self._config(tid)).values or {}).get("trace", [])
            for ev in saved:
                bus.publish(tid, {k: v for k, v in ev.items() if k != "seq"})
        with self._lock:
            if tid in self._running:
                raise Busy(f"trip {tid} is already running")
            self._running.add(tid)
        if sync:
            self._run(tid, payload)
        else:
            threading.Thread(target=self._run, args=(tid, payload), daemon=True).start()

    def _run(self, tid: str, payload: Any) -> None:
        try:
            self.graph.invoke(payload, self._config(tid))
        except Exception as exc:  # never leave a run hanging silently
            log.exception("trip %s failed", tid)
            event(tid, "error", "runner", f"run failed: {type(exc).__name__}: {str(exc)[:200]}")
            try:
                self.graph.update_state(self._config(tid), {"status": "failed", "final_message": str(exc)[:300]})
            except Exception:
                pass
        finally:
            with self._lock:
                self._running.discard(tid)
            view = self.view(tid)
            event(tid, "paused" if view["status"] in ("awaiting_approval", "needs_clarification") else "run_end",
                  "runner", f"status: {view['status']}", status=view["status"])

    # ---- public API
    def start(self, goal: str, user_id: str = "demo", form_constraints: dict | None = None, sync: bool = False) -> str:
        tid = uuid.uuid4().hex[:12]
        self._launch(tid, {"goal": goal, "user_id": user_id, "form_constraints": form_constraints, "trace": []}, sync)
        return tid

    def _interrupt(self, tid: str) -> dict | None:
        snap = self.graph.get_state(self._config(tid))
        for task in snap.tasks:
            for intr in task.interrupts:
                return intr.value
        return None

    def exists(self, tid: str) -> bool:
        return bool(self.graph.get_state(self._config(tid)).values)

    def resume(self, tid: str, value: dict, expect: str, sync: bool = False) -> None:
        if not self.exists(tid):
            raise NotFound(tid)
        intr = self._interrupt(tid)
        if not intr or intr.get("type") != expect:
            raise Busy(f"trip {tid} is not waiting for {expect}")
        self._launch(tid, Command(resume=value), sync)

    def change(self, tid: str, change: dict, sync: bool = False) -> None:
        """Dynamic replanning: works while waiting for approval or after the trip is finished."""
        if not self.exists(tid):
            raise NotFound(tid)
        intr = self._interrupt(tid)
        if intr and intr.get("type") == "approval":
            self._launch(tid, Command(resume={"action": "change", "changes": change}), sync)
        elif intr:
            raise Busy(f"trip {tid} is waiting for {intr.get('type')}")
        else:
            values = self.graph.get_state(self._config(tid)).values
            if not values.get("constraints"):
                raise Busy("trip has no plan to change yet")
            self._launch(tid, {"pending_change": change}, sync)

    def view(self, tid: str) -> dict:
        snap = self.graph.get_state(self._config(tid))
        v = snap.values or {}
        if not v:
            raise NotFound(tid)
        intr = None
        for task in snap.tasks:
            for i in task.interrupts:
                intr = i.value
        with self._lock:
            running = tid in self._running
        if running:
            status = "running"
        elif intr:
            status = "awaiting_approval" if intr.get("type") == "approval" else "needs_clarification"
        else:
            status = v.get("status", "unknown")
        message = v.get("final_message")
        if status == "running" and not running:
            # nothing is working on it any more (server restarted mid-run): don't leave the page spinning
            status, message = "failed", "Planning was interrupted. Please start the trip again."
        return {
            "thread_id": tid, "status": status, "goal": v.get("goal"), "constraints": v.get("constraints"),
            "sub_goals": v.get("sub_goals"), "itinerary": v.get("itinerary"), "validation": v.get("validation"),
            "interrupt": intr, "message": message, "partial": v.get("partial", False),
            "replan_history": v.get("replan_history", []), "limitations": v.get("limitations", []),
            "stats": {"steps": v.get("total_steps", 0), "retries": v.get("retry_count", 0),
                      "replans": len(v.get("replan_history", [])), "llm_calls": v.get("llm_calls", 0),
                      "prompt_version": v.get("prompt_version")},
            "version": v.get("version", 0),
        }

    def trace(self, tid: str) -> list[dict]:
        live = bus.since(tid, 0)
        if live:
            return live
        return (self.graph.get_state(self._config(tid)).values or {}).get("trace", [])


_runner: TripRunner | None = None


def get_runner() -> TripRunner:
    global _runner
    if _runner is None:
        _runner = TripRunner()
    return _runner


def set_runner(r: TripRunner | None) -> None:
    global _runner
    _runner = r
