"""Shared helpers for tools: HTTP with retry/backoff, the place gazetteer, geo math."""
from __future__ import annotations

import logging
import math
import time
from typing import Any

import httpx

from app.config import get_settings

log = logging.getLogger("musafir.tools")


class ToolError(RuntimeError):
    """A tool could not get live data, even after retries."""


def http_get_json(url: str, params: dict[str, Any] | None = None, retries: int | None = None) -> Any:
    """GET with retry and exponential backoff on network errors, 429 and 5xx."""
    s = get_settings()
    retries = s.max_tool_retries if retries is None else retries
    headers = {"User-Agent": s.user_agent, "Accept": "application/json"}
    last: Exception | None = None
    for attempt in range(retries + 1):
        try:
            r = httpx.get(url, params=params, headers=headers, timeout=s.http_timeout_seconds)
            if r.status_code == 429 or r.status_code >= 500:
                raise ToolError(f"http {r.status_code} from {url}")
            r.raise_for_status()
            return r.json()
        except (httpx.HTTPError, ToolError, ValueError) as exc:
            last = exc
            log.warning("GET %s failed (attempt %s): %s", url, attempt + 1, exc)
            if attempt < retries:
                time.sleep(0.5 * (2**attempt))
    raise ToolError(f"{url} failed after {retries + 1} attempts: {last}")


# Known places, used for fast geocoding, scope checks and as a fallback when
# Nominatim is down. Coordinates are approximate town centres.
GAZETTEER: dict[str, dict[str, Any]] = {
    "islamabad": {"lat": 33.6844, "lon": 73.0479, "aliases": ["isb"]},
    "rawalpindi": {"lat": 33.5651, "lon": 73.0169, "aliases": ["pindi"]},
    "lahore": {"lat": 31.5204, "lon": 74.3587, "aliases": ["lhr"]},
    "multan": {"lat": 30.1575, "lon": 71.5249, "aliases": []},
    "sukkur": {"lat": 27.7052, "lon": 68.8574, "aliases": ["sukkar"]},
    "sargodha": {"lat": 32.0836, "lon": 72.6711, "aliases": []},
    "faisalabad": {"lat": 31.4504, "lon": 73.1350, "aliases": ["lyallpur"]},
    "bahawalpur": {"lat": 29.3956, "lon": 71.6836, "aliases": []},
    "hyderabad": {"lat": 25.3960, "lon": 68.3578, "aliases": []},
    "quetta": {"lat": 30.1798, "lon": 66.9750, "aliases": []},
    "gwadar": {"lat": 25.1264, "lon": 62.3225, "aliases": []},
    "karachi": {"lat": 24.8607, "lon": 67.0011, "aliases": ["khi"]},
    "sialkot": {"lat": 32.4945, "lon": 74.5229, "aliases": []},
    "gujranwala": {"lat": 32.1877, "lon": 74.1945, "aliases": []},
    "sahiwal": {"lat": 30.6682, "lon": 73.1114, "aliases": []},
    "okara": {"lat": 30.8081, "lon": 73.4458, "aliases": []},
    "rahim yar khan": {"lat": 28.4212, "lon": 70.2989, "aliases": []},
    "dera ghazi khan": {"lat": 30.0489, "lon": 70.6455, "aliases": ["dg khan"]},
    "khuzdar": {"lat": 27.8120, "lon": 66.6110, "aliases": []},
    "peshawar": {"lat": 34.0151, "lon": 71.5249, "aliases": []},
    "abbottabad": {"lat": 34.1688, "lon": 73.2215, "aliases": []},
    "murree": {"lat": 33.9070, "lon": 73.3943, "aliases": []},
    "nathia gali": {"lat": 34.0730, "lon": 73.3810, "aliases": ["nathiagali", "galiyat"]},
    "balakot": {"lat": 34.5480, "lon": 73.3530, "aliases": []},
    "shogran": {"lat": 34.6440, "lon": 73.4670, "aliases": []},
    "kaghan": {"lat": 34.7790, "lon": 73.5250, "aliases": ["kaghan valley"]},
    "naran": {"lat": 34.9090, "lon": 73.6510, "aliases": ["naran kaghan", "naran valley"]},
    "babusar top": {"lat": 35.1480, "lon": 74.0440, "aliases": ["babusar", "babusar pass"]},
    "chilas": {"lat": 35.4200, "lon": 74.0960, "aliases": []},
    "besham": {"lat": 34.9300, "lon": 72.8800, "aliases": []},
    "dasu": {"lat": 35.2920, "lon": 73.2900, "aliases": ["komila"]},
    "gilgit": {"lat": 35.9208, "lon": 74.3080, "aliases": []},
    "hunza": {"lat": 36.3167, "lon": 74.6600, "aliases": ["karimabad", "hunza valley", "aliabad"]},
    "attabad lake": {"lat": 36.3300, "lon": 74.8650, "aliases": ["attabad"]},
    "passu": {"lat": 36.4640, "lon": 74.8930, "aliases": ["gulmit", "gojal", "upper hunza"]},
    "sost": {"lat": 36.6930, "lon": 75.0080, "aliases": []},
    "khunjerab pass": {"lat": 36.8500, "lon": 75.4280, "aliases": ["khunjerab"]},
    "fairy meadows": {"lat": 35.3880, "lon": 74.5800, "aliases": ["raikot", "nanga parbat base"]},
    "skardu": {"lat": 35.2971, "lon": 75.6333, "aliases": ["baltistan"]},
    "deosai": {"lat": 35.0300, "lon": 75.4500, "aliases": ["deosai plains"]},
    "shigar": {"lat": 35.4240, "lon": 75.7400, "aliases": []},
    "khaplu": {"lat": 35.1580, "lon": 76.3360, "aliases": []},
    "swat": {"lat": 34.7717, "lon": 72.3600, "aliases": ["mingora", "swat valley", "saidu sharif"]},
    "malam jabba": {"lat": 34.7990, "lon": 72.5720, "aliases": []},
    "kalam": {"lat": 35.4870, "lon": 72.5780, "aliases": []},
    "chitral": {"lat": 35.8510, "lon": 71.7860, "aliases": []},
    "muzaffarabad": {"lat": 34.3700, "lon": 73.4710, "aliases": []},
    "neelum": {"lat": 34.6600, "lon": 73.9500, "aliases": ["keran", "neelum valley", "sharda", "kel"]},
}


def lookup_place(name: str) -> dict[str, Any] | None:
    key = name.strip().lower()
    for canon, info in GAZETTEER.items():
        if key == canon or key in info["aliases"]:
            return {"name": canon.title(), "lat": info["lat"], "lon": info["lon"], "source": "gazetteer"}
    return None


def find_places_in_text(text: str) -> list[str]:
    """Canonical place names mentioned in free text, in order of appearance."""
    low = text.lower()
    hits: list[tuple[int, str]] = []
    for canon, info in GAZETTEER.items():
        for name in [canon, *info["aliases"]]:
            idx = _word_index(low, name)
            if idx >= 0:
                hits.append((idx, canon))
                break
    hits.sort()
    seen: list[str] = []
    for _, canon in hits:
        if canon not in seen:
            seen.append(canon)
    return seen


def _word_index(text: str, word: str) -> int:
    import re

    m = re.search(rf"\b{re.escape(word)}\b", text)
    return m.start() if m else -1


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))
