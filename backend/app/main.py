"""FastAPI entry point."""
from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings

app = FastAPI(
    title="Musafir API",
    version="0.1.0",
    description="Agentic trip planner for domestic travel in Pakistan. "
    "All costs are estimates. Musafir never books or pays for anything.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict:
    s = get_settings()
    return {
        "status": "ok",
        "llm": {"gemini": bool(s.gemini_api_key), "groq": bool(s.groq_api_key)},
    }
