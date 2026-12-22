"""Accounts: sign up, sign in, sign out, current user.

Kept small on purpose. Passwords are hashed with PBKDF2-SHA256 (200k rounds,
per-user salt); the plain password is never stored or logged. A sign in gives
an opaque bearer token stored as a SHA-256 hash, valid for 7 days. Repeated
failed sign ins for one email are locked out for 5 minutes.

Each account gets a `user_id` (u_<n>) that the rest of the API already uses
for trips and preferences.
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import sqlite3
import threading
import time
from datetime import datetime, timezone

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field, field_validator

from app import firebase
from app.config import get_settings

PBKDF2_ROUNDS = 200_000
TOKEN_TTL_S = 7 * 24 * 3600
MAX_FAILS = 5
LOCK_S = 300

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}$")
NAME_RE = re.compile(r"^[A-Za-z][A-Za-z .'-]{1,59}$")
COMMON_PASSWORDS = {"password", "password1", "12345678", "123456789", "qwerty123", "iloveyou",
                    "11111111", "abc12345", "pakistan", "pakistan1", "password123", "musafir1"}


def check_email(v: str) -> str:
    v = (v or "").strip().lower()
    if not v:
        raise ValueError("Enter your email address.")
    if len(v) > 254 or not EMAIL_RE.match(v) or ".." in v:
        raise ValueError("Enter a valid email address, like name@example.com.")
    return v


def check_password(v: str, email: str = "", name: str = "") -> str:
    if not v:
        raise ValueError("Enter a password.")
    if len(v) < 8:
        raise ValueError("Password must be at least 8 characters.")
    if len(v) > 128:
        raise ValueError("Password must be at most 128 characters.")
    if v != v.strip():
        raise ValueError("Password can't start or end with a space.")
    if not re.search(r"[A-Za-z]", v) or not re.search(r"\d", v):
        raise ValueError("Password needs at least one letter and one number.")
    if v.lower() in COMMON_PASSWORDS:
        raise ValueError("That password is too common. Pick another.")
    local = email.split("@")[0].lower()
    if len(local) >= 4 and local in v.lower():
        raise ValueError("Password can't contain your email name.")
    return v


def check_name(v: str) -> str:
    v = " ".join((v or "").split())
    if not v:
        raise ValueError("Enter your name.")
    if not NAME_RE.match(v):
        raise ValueError("Name must be 2 to 60 letters (spaces, . ' - allowed).")
    return v


def hash_password(pw: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, PBKDF2_ROUNDS)
    return f"pbkdf2_sha256${PBKDF2_ROUNDS}${salt.hex()}${dk.hex()}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        _, rounds, salt, digest = stored.split("$")
        dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), int(rounds))
        return hmac.compare_digest(dk.hex(), digest)
    except (ValueError, TypeError):
        return False


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class AuthStore:
    def __init__(self, path: str | None = None):
        self.path = path or str(get_settings().data_dir / "auth.db")
        self._conn = sqlite3.connect(self.path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        self._fails: dict[str, tuple[int, float]] = {}
        with self._lock:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS accounts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    email TEXT UNIQUE NOT NULL,
                    name TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    last_login TEXT
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash TEXT PRIMARY KEY,
                    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                    expires_at REAL NOT NULL
                );
                """
            )
            self._conn.commit()

    @staticmethod
    def _public(row: sqlite3.Row) -> dict:
        return {"user_id": f"u_{row['id']}", "email": row["email"], "name": row["name"],
                "created_at": row["created_at"]}

    def signup(self, email: str, name: str, password: str) -> dict:
        with self._lock:
            if self._conn.execute("SELECT 1 FROM accounts WHERE email=?", (email,)).fetchone():
                raise HTTPException(409, "An account with this email already exists. Sign in instead.")
            cur = self._conn.execute(
                "INSERT INTO accounts(email, name, password_hash, created_at) VALUES (?,?,?,?)",
                (email, name, hash_password(password), _now()))
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM accounts WHERE id=?", (cur.lastrowid,)).fetchone()
        return self._public(row)

    def upsert_external(self, email: str, name: str) -> dict:
        """Account for someone who signed in with Firebase (Google or email). No local password."""
        with self._lock:
            row = self._conn.execute("SELECT * FROM accounts WHERE email=?", (email,)).fetchone()
            if not row:
                cur = self._conn.execute(
                    "INSERT INTO accounts(email, name, password_hash, created_at) VALUES (?,?,?,?)",
                    (email, name, "!firebase", _now()))
                self._conn.commit()
                row = self._conn.execute("SELECT * FROM accounts WHERE id=?", (cur.lastrowid,)).fetchone()
        return self._public(row)

    def login(self, email: str, password: str) -> dict:
        n, until = self._fails.get(email, (0, 0.0))
        if until > time.time():
            wait = int(until - time.time()) + 1
            raise HTTPException(429, f"Too many failed attempts. Try again in {wait} seconds.")
        with self._lock:
            row = self._conn.execute("SELECT * FROM accounts WHERE email=?", (email,)).fetchone()
        if not row or not verify_password(password, row["password_hash"]):
            n += 1
            self._fails[email] = (0, time.time() + LOCK_S) if n >= MAX_FAILS else (n, 0.0)
            raise HTTPException(401, "Email or password is incorrect.")
        self._fails.pop(email, None)
        return self._public(row)

    def create_session(self, user: dict) -> str:
        token = secrets.token_urlsafe(32)
        aid = int(user["user_id"][2:])
        with self._lock:
            self._conn.execute("DELETE FROM sessions WHERE expires_at < ?", (time.time(),))
            self._conn.execute("INSERT INTO sessions VALUES (?,?,?)",
                               (hashlib.sha256(token.encode()).hexdigest(), aid, time.time() + TOKEN_TTL_S))
            self._conn.execute("UPDATE accounts SET last_login=? WHERE id=?", (_now(), aid))
            self._conn.commit()
        return token

    def user_for_token(self, token: str) -> dict | None:
        th = hashlib.sha256(token.encode()).hexdigest()
        with self._lock:
            row = self._conn.execute(
                "SELECT a.* FROM sessions s JOIN accounts a ON a.id = s.account_id "
                "WHERE s.token_hash=? AND s.expires_at > ?", (th, time.time())).fetchone()
        return self._public(row) if row else None

    def logout(self, token: str) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM sessions WHERE token_hash=?",
                               (hashlib.sha256(token.encode()).hexdigest(),))
            self._conn.commit()


_store: AuthStore | None = None


def get_auth_store() -> AuthStore:
    global _store
    if _store is None:
        _store = AuthStore()
    return _store


class SignupBody(BaseModel):
    name: str = Field(..., max_length=80)
    email: str = Field(..., max_length=254)
    password: str = Field(..., max_length=200)

    @field_validator("name")
    @classmethod
    def _n(cls, v: str) -> str:
        return check_name(v)

    @field_validator("email")
    @classmethod
    def _e(cls, v: str) -> str:
        return check_email(v)


class LoginBody(BaseModel):
    email: str = Field(..., max_length=254)
    password: str = Field(..., min_length=1, max_length=200)

    @field_validator("email")
    @classmethod
    def _e(cls, v: str) -> str:
        return check_email(v)


def _bearer(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Not signed in.")
    return authorization.split(" ", 1)[1].strip()


def current_user(authorization: str | None) -> dict:
    user = get_auth_store().user_for_token(_bearer(authorization))
    if not user:
        raise HTTPException(401, "Your session has expired. Sign in again.")
    return user


def authorize(user_id: str, authorization: str | None) -> None:
    """On a public deployment (REQUIRE_AUTH), a user_id may only be used by its signed in owner."""
    if get_settings().require_auth and current_user(authorization)["user_id"] != user_id:
        raise HTTPException(403, "That belongs to another account.")


router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/signup")
def signup(body: SignupBody) -> dict:
    # public servers create accounts through Firebase only; this route proves nothing about the email
    if get_settings().require_auth:
        raise HTTPException(403, "Create your account from the sign up page.")
    try:
        check_password(body.password, body.email, body.name)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    store = get_auth_store()
    user = store.signup(body.email, body.name, body.password)
    return {"token": store.create_session(user), "user": user}


@router.post("/login")
def login(body: LoginBody) -> dict:
    store = get_auth_store()
    user = store.login(body.email, body.password)
    return {"token": store.create_session(user), "user": user}


class FirebaseBody(BaseModel):
    id_token: str = Field(..., min_length=20, max_length=4096)
    name: str | None = Field(None, max_length=80)


@router.get("/config")
def auth_config() -> dict:
    """Lets the frontend know whether Firebase sign in is available."""
    return {"firebase": firebase.enabled()}


@router.post("/firebase")
def firebase_login(body: FirebaseBody) -> dict:
    """Exchange a Firebase ID token (email or Google sign in) for a Musafir session."""
    if not firebase.enabled():
        raise HTTPException(503, "Firebase sign in is not set up on the server.")
    try:
        claims = firebase.verify_id_token(body.id_token)
    except Exception:
        raise HTTPException(401, "Could not verify your sign in. Try again.")
    email = (claims.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(400, "Your account has no email address.")
    name = " ".join((claims.get("name") or body.name or email.split("@")[0]).split())[:60] or "Traveller"
    store = get_auth_store()
    user = store.upsert_external(email, name)
    provider = (claims.get("firebase") or {}).get("sign_in_provider", "unknown")
    firebase.save_profile(claims["uid"], email, user["name"], provider, user["user_id"])
    return {"token": store.create_session(user), "user": user}


@router.get("/me")
def me(authorization: str | None = Header(None)) -> dict:
    return current_user(authorization)


@router.post("/logout")
def logout(authorization: str | None = Header(None)) -> dict:
    get_auth_store().logout(_bearer(authorization))
    return {"ok": True}
