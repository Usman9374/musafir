"""Real hotel names near an overnight stop, from OpenStreetMap. Best effort: no results is fine."""
from __future__ import annotations

import re
import threading
import time
from urllib.parse import quote_plus

from app.tools.common import ToolError, http_get_json
from app.tools.route import NOMINATIM_URL

_cache: dict[str, list[dict]] = {}
_lock = threading.Lock()
_last_call = 0.0
_SKIP = re.compile(r"hostel|college|university|school", re.I)


def find_hotels(area: str, limit: int = 3) -> list[dict]:
    global _last_call
    town = area.split("/")[0].strip()
    key = town.lower()
    with _lock:
        if key in _cache:
            return _cache[key]
        time.sleep(max(0.0, 1.1 - (time.monotonic() - _last_call)))  # Nominatim allows 1 request a second
        try:
            rows = http_get_json(
                NOMINATIM_URL,
                {"q": f"hotel in {town}", "format": "json", "limit": 20, "countrycodes": "pk", "accept-language": "en"},
                retries=0,
            )
        except ToolError:
            return []
        finally:
            _last_call = time.monotonic()
        out: list[dict] = []
        for r in rows or []:
            name = (r.get("name") or "").strip()
            if r.get("type") not in ("hotel", "guest_house", "motel") or not re.search(r"[A-Za-z]", name):
                continue
            if _SKIP.search(name) or any(h["name"].lower() == name.lower() for h in out):
                continue
            out.append({"name": name, "map_url": f"https://www.google.com/maps/search/?api=1&query={quote_plus(f'{name}, {town}')}"})
            if len(out) == limit:
                break
        _cache[key] = out
        return out


def add_hotels(itin: dict) -> None:
    for day in itin["days"]:
        stay = day.get("stay")
        if stay and stay.get("area"):
            stay["hotels"] = find_hotels(stay["area"])
