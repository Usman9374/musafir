"""search_travel_knowledge: retrieval over the travel guides (ChromaDB)."""
from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field

from app.memory import vector_store


class KnowledgeInput(BaseModel):
    query: str = Field(..., description="What to look up, e.g. 'best stay area in Hunza' or 'Babusar closure season'")
    k: int = Field(4, ge=1, le=8, description="How many chunks to return")


def search_travel_knowledge(query: str, k: int = 4) -> dict[str, Any]:
    """Relevant guide chunks with their source document, for citing in the itinerary."""
    chunks = vector_store.search(query, k)
    return {
        "query": query,
        "results": chunks,
        "sources": sorted({c["source"] for c in chunks}),
        "source": "chromadb",
    }
