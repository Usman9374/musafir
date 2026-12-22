"""LLM client: Gemini first, Groq on any error, timeout or quota hit.

Every call returns the provider that answered, so the trace can show it.
If no key is configured, or both providers fail, LLMUnavailable is raised and
the caller falls back to its deterministic rule-based path (logged as
provider "rules").
"""
from __future__ import annotations

import json
import logging
import re
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Sequence

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage

from app.config import Settings, get_settings

log = logging.getLogger("musafir.llm")


class LLMUnavailable(RuntimeError):
    """No provider configured, or every provider failed."""


@dataclass
class LLMResult:
    message: AIMessage
    provider: str
    model: str
    latency_ms: int
    attempts: list[dict] = field(default_factory=list)

    @property
    def text(self) -> str:
        content = self.message.content
        if isinstance(content, list):
            parts = [c.get("text", "") if isinstance(c, dict) else str(c) for c in content]
            return "".join(parts)
        return str(content or "")


ProviderFactory = Callable[[], BaseChatModel]


def _gemini_factory(s: Settings, model: str) -> ProviderFactory:
    def make() -> BaseChatModel:
        from langchain_google_genai import ChatGoogleGenerativeAI

        # Gemini 3 thinks at length by default, which ran past the request timeout
        extra = {"thinking_level": "low"} if model.startswith("gemini-3") else {}
        return ChatGoogleGenerativeAI(
            model=model,
            google_api_key=s.gemini_api_key,
            timeout=s.llm_timeout_seconds,
            max_retries=0,
            temperature=0.3,
            **extra,
        )

    return make


def _groq_factory(s: Settings, model: str) -> ProviderFactory:
    def make() -> BaseChatModel:
        from langchain_groq import ChatGroq

        # less reasoning means faster answers and far fewer of the free tier's tokens
        extra = {"reasoning_effort": "low"} if "gpt-oss" in model else {}
        return ChatGroq(
            model=model,
            api_key=s.groq_api_key,
            timeout=s.llm_timeout_seconds,
            max_retries=0,
            temperature=0.3,
            **extra,
        )

    return make


class LLMClient:
    def __init__(self, providers: list[tuple[str, str, ProviderFactory]] | None = None):
        if providers is None:
            s = get_settings()
            gemini_providers: list[tuple[str, str, ProviderFactory]] = []
            groq_providers: list[tuple[str, str, ProviderFactory]] = []
            if s.gemini_api_key:
                gemini_providers.append(("gemini", s.gemini_model, _gemini_factory(s, s.gemini_model)))
                # a second Gemini model has its own free-tier quota
                if s.gemini_fallback_model and s.gemini_fallback_model != s.gemini_model:
                    gemini_providers.append(("gemini-lite", s.gemini_fallback_model,
                                             _gemini_factory(s, s.gemini_fallback_model)))
            if s.groq_api_key:
                groq_providers.append(("groq", s.groq_model, _groq_factory(s, s.groq_model)))
                # each Groq model has its own per-minute token quota
                if s.groq_fallback_model and s.groq_fallback_model != s.groq_model:
                    groq_providers.append(("groq-fallback", s.groq_fallback_model,
                                           _groq_factory(s, s.groq_fallback_model)))
            pref = (s.llm_provider or "groq").strip().lower()
            if pref == "groq":
                providers = groq_providers
            elif pref == "gemini":
                providers = gemini_providers + groq_providers
            else:
                # flash-lite answers much faster than flash and has a larger free quota
                providers = groq_providers + sorted(gemini_providers, key=lambda p: p[0] != "gemini-lite")
        self.providers = providers
        self._cache: dict[str, BaseChatModel] = {}
        # provider -> time until which it is skipped after a rate limit (free tiers reset per minute)
        self._cooldown: dict[str, float] = {}
        # same for timeouts and outages, but these are still tried if nothing else is left
        self._slow: dict[str, float] = {}

    @property
    def available(self) -> bool:
        return bool(self.providers)

    def _model(self, name: str, factory: ProviderFactory) -> BaseChatModel:
        if name not in self._cache:
            self._cache[name] = factory()
        return self._cache[name]

    def invoke(
        self,
        messages: Sequence[BaseMessage],
        tools: Sequence[Any] | None = None,
    ) -> LLMResult:
        if not self.providers:
            raise LLMUnavailable("no LLM key configured")
        attempts: list[dict] = []
        now = time.monotonic()
        allowed = [p for p in self.providers if self._cooldown.get(p[0], 0) <= now]
        ready = [p for p in allowed if self._slow.get(p[0], 0) <= now] or allowed
        if not ready:
            raise LLMUnavailable("all providers in rate-limit cooldown")
        for name, model_name, factory in ready:
            t0 = time.perf_counter()
            try:
                model = self._model(name, factory)
                runnable = model.bind_tools(list(tools)) if tools else model
                msg = runnable.invoke(list(messages))
                ms = int((time.perf_counter() - t0) * 1000)
                attempts.append({"provider": name, "ok": True, "latency_ms": ms})
                log.info("llm answered by %s in %sms", name, ms)
                return LLMResult(msg, name, model_name, ms, attempts)
            except Exception as exc:  # quota, timeout, network, bad key...
                ms = int((time.perf_counter() - t0) * 1000)
                attempts.append(
                    {"provider": name, "ok": False, "latency_ms": ms, "error": _short(exc)}
                )
                log.warning("llm provider %s failed: %s", name, _short(exc))
                if _is_rate_limit(exc):
                    self._cooldown[name] = time.monotonic() + _retry_after(exc)
                elif _is_unavailable(exc):
                    self._slow[name] = time.monotonic() + UNAVAILABLE_COOLDOWN_S
        raise LLMUnavailable(f"all providers failed: {attempts}")

    def invoke_json(self, system: str, user: str) -> tuple[dict, LLMResult]:
        """Ask for a JSON object and parse it. One repair attempt on bad JSON."""
        msgs: list[BaseMessage] = [
            SystemMessage(system),
            HumanMessage(user + "\n\nRespond with a single JSON object only, no prose."),
        ]
        res = self.invoke(msgs)
        try:
            return extract_json(res.text), res
        except ValueError:
            msgs += [res.message, HumanMessage("That was not valid JSON. Return only the JSON object.")]
            res2 = self.invoke(msgs)
            res2.attempts = res.attempts + res2.attempts
            return extract_json(res2.text), res2


def extract_json(text: str) -> dict:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    try:
        obj = json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start == -1 or end <= start:
            raise ValueError("no json object found")
        try:
            obj = json.loads(text[start : end + 1])
        except json.JSONDecodeError as exc:
            raise ValueError(str(exc)) from exc
    if not isinstance(obj, dict):
        raise ValueError("json is not an object")
    return obj


RATE_LIMIT_COOLDOWN_S = 60.0
UNAVAILABLE_COOLDOWN_S = 120.0


def _retry_after(exc: Exception) -> float:
    """Seconds to wait, from a message like "try again in 1m2.5s"; a minute if it doesn't say."""
    m = re.search(r"try again in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?", str(exc), re.I)
    if not m or not any(m.groups()):
        return RATE_LIMIT_COOLDOWN_S
    h, mins, secs = (float(g or 0) for g in m.groups())
    return h * 3600 + mins * 60 + secs + 1


def _is_unavailable(exc: Exception) -> bool:
    text = f"{type(exc).__name__} {exc}".lower()
    return any(k in text for k in ("timeout", "timed out", "deadline", "503", "504", "unavailable"))


def _is_rate_limit(exc: Exception) -> bool:
    text = f"{type(exc).__name__} {exc}"
    return any(k in text for k in ("429", "RESOURCE_EXHAUSTED", "RateLimit", "rate limit"))


def _short(exc: Exception) -> str:
    return f"{type(exc).__name__}: {str(exc)[:200]}"


_client: LLMClient | None = None


def get_llm() -> LLMClient:
    global _client
    if _client is None:
        _client = LLMClient()
    return _client


def set_llm(client: LLMClient | None) -> None:
    """Swap the client (used by tests and after keys change)."""
    global _client
    _client = client
