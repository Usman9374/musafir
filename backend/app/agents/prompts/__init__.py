"""Versioned system prompts. The version is logged with every run."""
from __future__ import annotations

import hashlib
from functools import lru_cache
from pathlib import Path

PROMPT_DIR = Path(__file__).parent
CURRENT_VERSION = "v1"


@lru_cache
def load_prompt(version: str = CURRENT_VERSION) -> tuple[str, str, str]:
    """Returns (text without front matter, version, short sha)."""
    raw = (PROMPT_DIR / f"{version}.md").read_text(encoding="utf-8")
    body = raw.split("---", 2)[2].strip() if raw.startswith("---") else raw
    return body, version, hashlib.sha256(raw.encode()).hexdigest()[:10]
