"""Settings loaded from backend/.env and the environment."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
# also export .env to os.environ so optional LangSmith tracing (LANGSMITH_*) is picked up
load_dotenv(BACKEND_DIR / ".env", override=False)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore"
    )

    gemini_api_key: str = ""
    groq_api_key: str = ""
    llm_provider: str = "groq"  # "groq" (Groq only), "gemini" (Gemini then Groq), or "auto" (Groq then Gemini)
    gemini_model: str = "gemini-3.5-flash"
    gemini_fallback_model: str = "gemini-3.5-flash-lite"
    groq_model: str = "openai/gpt-oss-120b"

    groq_fallback_model: str = "openai/gpt-oss-20b"

    llm_timeout_seconds: float = 20.0
    http_timeout_seconds: float = 15.0
    musafir_data_dir: str = "data"

    # set on public deployments: every user_id must belong to the signed in caller
    require_auth: bool = False

    # agent limits
    max_agent_steps: int = 8
    max_replans: int = 3
    max_tool_retries: int = 2

    # n8n automation (Phase 5)
    use_n8n: bool = False
    n8n_trip_webhook: str = ""
    n8n_notify_webhook: str = ""

    user_agent: str = "musafir-trip-planner/0.1 (student project)"

    @property
    def data_dir(self) -> Path:
        p = Path(self.musafir_data_dir)
        if not p.is_absolute():
            p = BACKEND_DIR / p
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def guides_dir(self) -> Path:
        return BACKEND_DIR / "knowledge" / "guides"

    @property
    def has_llm(self) -> bool:
        if (self.llm_provider or "").strip().lower() == "groq":
            return bool(self.groq_api_key)
        return bool(self.gemini_api_key or self.groq_api_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()
