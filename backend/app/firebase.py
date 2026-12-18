"""Firebase: verify sign-in tokens and keep user profiles in Firestore.

Uses only google-auth and requests (no heavy SDK), so it installs fast everywhere.

Verifying a Firebase ID token needs just the project id and Google's public keys, so sign in
works on any machine. Saving profiles to Firestore also needs the service account, found at
(first match wins):
  1. FIREBASE_CREDENTIALS_JSON  - the whole service account JSON as one string (for hosting)
  2. FIREBASE_CREDENTIALS       - path to the service account file
  3. backend/secrets/firebase-service-account.json
The service account file is a secret. It is git ignored and must never be committed.
"""
from __future__ import annotations

import json
import logging
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
from google.auth import jwt
from google.oauth2 import service_account

from app.config import BACKEND_DIR

log = logging.getLogger("musafir.firebase")

PROJECT_ID = os.environ.get("FIREBASE_PROJECT_ID", "musafir-82723")
DEFAULT_CRED_PATH = BACKEND_DIR / "secrets" / "firebase-service-account.json"
USERS_COLLECTION = "users"
_SCOPES = ["https://www.googleapis.com/auth/datastore"]

_session = None
_session_tried = False


def enabled() -> bool:
    """Token verification only needs the project id, so this is always on."""
    return bool(PROJECT_ID)


_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
_certs: dict = {"at": 0.0, "keys": {}}


def _signing_certs(force: bool = False) -> dict:
    if force or not _certs["keys"] or time.time() - _certs["at"] > 3600:
        r = requests.get(_CERTS_URL, timeout=10)
        r.raise_for_status()
        _certs.update(at=time.time(), keys=r.json())
    return _certs["keys"]


def verify_id_token(token: str) -> dict:
    """Return the verified claims (email, name, firebase.sign_in_provider, ...) or raise ValueError."""
    try:
        claims = jwt.decode(token, certs=_signing_certs(), audience=PROJECT_ID, clock_skew_in_seconds=10)
    except ValueError:
        # Google rotates its keys; refresh once in case this token uses a new one
        claims = jwt.decode(token, certs=_signing_certs(force=True), audience=PROJECT_ID, clock_skew_in_seconds=10)
    if claims.get("iss") != f"https://securetoken.google.com/{PROJECT_ID}" or not claims.get("sub"):
        raise ValueError("token is not from this Firebase project")
    claims["uid"] = claims["sub"]
    return claims


def _load_credentials():
    raw = os.environ.get("FIREBASE_CREDENTIALS_JSON", "").strip()
    if raw:
        return service_account.Credentials.from_service_account_info(json.loads(raw), scopes=_SCOPES)
    path = Path(os.environ.get("FIREBASE_CREDENTIALS", "") or DEFAULT_CRED_PATH)
    if not path.is_absolute():
        path = BACKEND_DIR / path
    if path.exists():
        return service_account.Credentials.from_service_account_file(str(path), scopes=_SCOPES)
    return None


def _firestore_session():
    """An authorised HTTP session for Firestore, or None when there is no service account."""
    global _session, _session_tried
    if not _session_tried:
        _session_tried = True
        try:
            creds = _load_credentials()
            if creds is None:
                log.warning("No Firebase service account found; sign in works but Firestore saving is off")
            else:
                from google.auth.transport.requests import AuthorizedSession

                _session = AuthorizedSession(creds)
        except Exception as exc:
            log.error("Could not load Firebase credentials: %s", exc)
    return _session


def _doc_url(uid: str) -> str:
    return (f"https://firestore.googleapis.com/v1/projects/{PROJECT_ID}/databases/(default)"
            f"/documents/{USERS_COLLECTION}/{uid}")


def _ts(dt: datetime) -> dict:
    return {"timestampValue": dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")}


def save_profile(uid: str, email: str, name: str, provider: str, local_user_id: str) -> None:
    """Create or update users/{uid} in Firestore. Never raises: sign in must not depend on it."""
    s = _firestore_session()
    if s is None:
        return
    try:
        url = _doc_url(uid)
        now = datetime.now(timezone.utc)
        fields = {
            "email": {"stringValue": email},
            "name": {"stringValue": name},
            "provider": {"stringValue": provider},
            "app_user_id": {"stringValue": local_user_id},
            "last_login": _ts(now),
        }
        exists = s.get(url, timeout=10).status_code == 200
        if not exists:
            fields["created_at"] = _ts(now)
        params = [("updateMask.fieldPaths", k) for k in fields]
        r = s.patch(url, params=params, json={"fields": fields}, timeout=10)
        if r.status_code >= 300:
            log.error("Firestore profile write failed (%s): %s", r.status_code, r.text[:300])
    except (requests.RequestException, ValueError) as exc:
        log.error("Firestore profile write failed: %s", exc)
