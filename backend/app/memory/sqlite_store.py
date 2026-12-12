"""Long-term memory in SQLite: users, preferences, trips, trip_versions.

Memory policy: preferences are saved only when the user sets them explicitly
(PUT /api/memory/preferences) or approves a trip that used them. Each value
records its source. Users can view, edit and delete everything.
"""
from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timezone
from typing import Any

from app.config import get_settings

ALLOWED_PREFS = {"home_city", "stay_tier", "transport_mode", "travellers", "interests", "max_drive_hours"}
STAY_TIERS = ("budget", "standard", "comfort", "luxury")
TRANSPORT_MODES = ("own_car", "hired_car", "bus", "flight")


def clean_preference(key: str, value: Any) -> Any:
    """Check one preference value and return it normalised. Raises ValueError with a plain message."""
    if key == "home_city":
        if not isinstance(value, str):
            raise ValueError("home_city must be text, like Islamabad")
        v = " ".join(value.split())
        if not 2 <= len(v) <= 60 or not all(ch.isalpha() or ch in " .'-" for ch in v):
            raise ValueError("home_city must be a city name of 2 to 60 letters")
        return v
    if key == "stay_tier":
        v = str(value).strip().lower()
        if v not in STAY_TIERS:
            raise ValueError(f"stay_tier must be one of {', '.join(STAY_TIERS)}")
        return v
    if key == "transport_mode":
        v = str(value).strip().lower()
        if v not in TRANSPORT_MODES:
            raise ValueError(f"transport_mode must be one of {', '.join(TRANSPORT_MODES)}")
        return v
    if key == "travellers":
        if isinstance(value, bool) or not isinstance(value, (int, float)) or int(value) != value:
            raise ValueError("travellers must be a whole number")
        if not 1 <= int(value) <= 20:
            raise ValueError("travellers must be between 1 and 20")
        return int(value)
    if key == "max_drive_hours":
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError("max_drive_hours must be a number")
        if not 1 <= value <= 16:
            raise ValueError("max_drive_hours must be between 1 and 16")
        return value
    if key == "interests":
        items = value.split(",") if isinstance(value, str) else value
        if not isinstance(items, list) or not all(isinstance(i, str) for i in items):
            raise ValueError("interests must be a list of words, like scenic, food")
        out: list[str] = []
        for i in items:
            i = i.strip().lower()
            if i and i not in out:
                if len(i) > 30:
                    raise ValueError("each interest must be 30 characters or less")
                out.append(i)
        if not out or len(out) > 10:
            raise ValueError("interests must have 1 to 10 items")
        return out
    raise ValueError(f"unknown preference key: {key}")

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS preferences (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    source TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
);
CREATE TABLE IF NOT EXISTS trips (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    goal TEXT NOT NULL,
    title TEXT,
    status TEXT NOT NULL,
    total_est_cost_pkr INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trip_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    reason TEXT,
    constraints_json TEXT NOT NULL,
    itinerary_json TEXT NOT NULL,
    total_est_cost_pkr INTEGER,
    approved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
"""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class SQLiteStore:
    def __init__(self, path: str | None = None):
        self.path = path or str(get_settings().data_dir / "musafir.db")
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(self.path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA foreign_keys = ON")
        self._conn.executescript(SCHEMA)
        self._conn.commit()

    def _exec(self, sql: str, args: tuple = ()) -> sqlite3.Cursor:
        with self._lock:
            cur = self._conn.execute(sql, args)
            self._conn.commit()
            return cur

    def _all(self, sql: str, args: tuple = ()) -> list[dict]:
        with self._lock:
            return [dict(r) for r in self._conn.execute(sql, args).fetchall()]

    def ensure_user(self, user_id: str) -> None:
        self._exec("INSERT OR IGNORE INTO users (id, created_at) VALUES (?, ?)", (user_id, _now()))

    # ----- preferences -----
    def get_preferences(self, user_id: str) -> dict[str, Any]:
        rows = self._all("SELECT key, value, source, updated_at FROM preferences WHERE user_id = ?", (user_id,))
        return {r["key"]: json.loads(r["value"]) for r in rows}

    def get_preferences_detailed(self, user_id: str) -> list[dict]:
        rows = self._all("SELECT key, value, source, updated_at FROM preferences WHERE user_id = ? ORDER BY key", (user_id,))
        return [{**r, "value": json.loads(r["value"])} for r in rows]

    def set_preferences(self, user_id: str, prefs: dict[str, Any], source: str = "user") -> dict[str, Any]:
        self.ensure_user(user_id)
        bad = set(prefs) - ALLOWED_PREFS
        if bad:
            raise ValueError(f"unknown preference keys: {sorted(bad)}; allowed: {sorted(ALLOWED_PREFS)}")
        cleaned = {k: (None if v is None else clean_preference(k, v)) for k, v in prefs.items()}
        for k, v in cleaned.items():
            if v is None:
                self.delete_preference(user_id, k)
                continue
            self._exec(
                "INSERT INTO preferences (user_id, key, value, source, updated_at) VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT(user_id, key) DO UPDATE SET value=excluded.value, source=excluded.source, "
                "updated_at=excluded.updated_at",
                (user_id, k, json.dumps(v), source, _now()),
            )
        return self.get_preferences(user_id)

    def delete_preference(self, user_id: str, key: str | None = None) -> int:
        if key:
            return self._exec("DELETE FROM preferences WHERE user_id = ? AND key = ?", (user_id, key)).rowcount
        return self._exec("DELETE FROM preferences WHERE user_id = ?", (user_id,)).rowcount

    # ----- trips -----
    def upsert_trip(self, trip_id: str, user_id: str, goal: str, status: str,
                    title: str | None = None, total: int | None = None) -> None:
        self.ensure_user(user_id)
        now = _now()
        self._exec(
            "INSERT INTO trips (id, user_id, goal, title, status, total_est_cost_pkr, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status=excluded.status, "
            "title=COALESCE(excluded.title, trips.title), "
            "total_est_cost_pkr=COALESCE(excluded.total_est_cost_pkr, trips.total_est_cost_pkr), "
            "updated_at=excluded.updated_at",
            (trip_id, user_id, goal, title, status, total, now, now),
        )

    def add_version(self, trip_id: str, constraints: dict, itinerary: dict, reason: str, approved: bool) -> int:
        rows = self._all("SELECT COALESCE(MAX(version), 0) AS v FROM trip_versions WHERE trip_id = ?", (trip_id,))
        version = rows[0]["v"] + 1
        self._exec(
            "INSERT INTO trip_versions (trip_id, version, reason, constraints_json, itinerary_json, "
            "total_est_cost_pkr, approved, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (trip_id, version, reason, json.dumps(constraints), json.dumps(itinerary),
             itinerary.get("total_est_cost_pkr"), int(approved), _now()),
        )
        return version

    def list_trips(self, user_id: str) -> list[dict]:
        return self._all(
            "SELECT t.*, (SELECT COUNT(*) FROM trip_versions v WHERE v.trip_id = t.id) AS versions "
            "FROM trips t WHERE user_id = ? ORDER BY updated_at DESC",
            (user_id,),
        )

    def get_trip(self, trip_id: str) -> dict | None:
        rows = self._all("SELECT * FROM trips WHERE id = ?", (trip_id,))
        if not rows:
            return None
        trip = rows[0]
        versions = self._all(
            "SELECT version, reason, total_est_cost_pkr, approved, created_at, itinerary_json "
            "FROM trip_versions WHERE trip_id = ? ORDER BY version",
            (trip_id,),
        )
        for v in versions:
            v["itinerary"] = json.loads(v.pop("itinerary_json"))
        trip["versions"] = versions
        return trip

    def delete_trip(self, trip_id: str, user_id: str) -> int:
        return self._exec("DELETE FROM trips WHERE id = ? AND user_id = ?", (trip_id, user_id)).rowcount


_store: SQLiteStore | None = None


def get_store() -> SQLiteStore:
    global _store
    if _store is None:
        _store = SQLiteStore()
    return _store


def reset_store(store: SQLiteStore | None = None) -> None:
    global _store
    _store = store
