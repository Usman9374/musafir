"""In-process trace bus: every node, tool call, retry, replan and provider switch.

Events are stored in the graph state (so they persist with the checkpoint) and
also pushed here so the SSE endpoint can stream them live.
"""
from __future__ import annotations

import threading
import time
from collections import defaultdict
from typing import Any


class TraceBus:
    def __init__(self) -> None:
        self._events: dict[str, list[dict]] = defaultdict(list)
        self._cond = threading.Condition()

    def publish(self, thread_id: str, event: dict) -> dict:
        with self._cond:
            event = {**event, "seq": len(self._events[thread_id])}
            self._events[thread_id].append(event)
            self._cond.notify_all()
        return event

    def since(self, thread_id: str, seq: int) -> list[dict]:
        with self._cond:
            return list(self._events.get(thread_id, [])[seq:])

    def wait(self, thread_id: str, seq: int, timeout: float = 15.0) -> list[dict]:
        with self._cond:
            self._cond.wait_for(lambda: len(self._events.get(thread_id, [])) > seq, timeout=timeout)
            return list(self._events.get(thread_id, [])[seq:])


bus = TraceBus()


def event(thread_id: str | None, type_: str, node: str, message: str, **data: Any) -> dict:
    ev = {"ts": round(time.time(), 3), "type": type_, "node": node, "message": message, "data": data}
    if thread_id:
        ev = bus.publish(thread_id, ev)
    return ev


def llm_events(thread_id: str | None, node: str, meta: dict) -> list[dict]:
    """Trace entries for an LLM call: provider used, and any provider switch."""
    out = []
    attempts = meta.get("attempts") or []
    failed = [a for a in attempts if not a.get("ok")]
    for f in failed:
        out.append(event(thread_id, "provider_switch", node,
                         f"{f['provider']} failed ({f.get('error', '')[:80]}), trying the next provider", **f))
    if meta.get("provider") and meta["provider"] != "rules":
        out.append(event(thread_id, "llm", node, f"answered by {meta['provider']} in {meta.get('latency_ms')} ms",
                         provider=meta["provider"], model=meta.get("model"), latency_ms=meta.get("latency_ms")))
    else:
        err = meta.get("llm_error", "")
        why = ("every provider failed (rate limit or timeout)" if "all providers failed" in err
               else "LLM answer could not be used" if err and "no LLM key" not in err
               else "no LLM key configured")
        out.append(event(thread_id, "llm", node, f"{why}, used the rule-based planner",
                         provider="rules", reason=meta.get("llm_error", "")[:160]))
    return out
