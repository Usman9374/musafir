"""ChromaDB store over the markdown travel guides in knowledge/guides."""
from __future__ import annotations

import hashlib
import logging
import re
from pathlib import Path
from typing import Any

from app.config import get_settings

log = logging.getLogger("musafir.rag")
COLLECTION = "travel_guides"
MAX_CHARS = 1200

_collection = None


def _client():
    import chromadb

    return chromadb.PersistentClient(path=str(get_settings().data_dir / "chroma"))


def get_collection():
    global _collection
    if _collection is None:
        _collection = _client().get_or_create_collection(COLLECTION, metadata={"hnsw:space": "cosine"})
    return _collection


def chunk_markdown(text: str, source: str) -> list[dict[str, Any]]:
    """Split on '## ' headings; long sections are split again on blank lines."""
    title_m = re.search(r"^# (.+)$", text, re.M)
    title = title_m.group(1).strip() if title_m else source
    chunks: list[dict[str, Any]] = []
    for part in re.split(r"(?m)^## ", text):
        part = part.strip()
        if not part or part.startswith("# "):
            # the intro before the first section
            body = re.sub(r"^# .+\n?", "", part).strip()
            if body:
                chunks.append({"section": "Overview", "text": body})
            continue
        heading, _, body = part.partition("\n")
        body = body.strip()
        buf = ""
        for para in re.split(r"\n\s*\n", body):
            if len(buf) + len(para) > MAX_CHARS and buf:
                chunks.append({"section": heading.strip(), "text": buf.strip()})
                buf = ""
            buf += para + "\n\n"
        if buf.strip():
            chunks.append({"section": heading.strip(), "text": buf.strip()})
    for c in chunks:
        c["source"] = source
        c["title"] = title
        c["text"] = f"{title} - {c['section']}\n{c['text']}"
    return chunks


def ingest(guides_dir: Path | None = None, reset: bool = True) -> dict[str, int]:
    global _collection
    guides_dir = guides_dir or get_settings().guides_dir
    client = _client()
    if reset:
        try:
            client.delete_collection(COLLECTION)
        except Exception:
            pass
    _collection = client.get_or_create_collection(COLLECTION, metadata={"hnsw:space": "cosine"})
    counts: dict[str, int] = {}
    for path in sorted(guides_dir.glob("*.md")):
        chunks = chunk_markdown(path.read_text(encoding="utf-8"), path.name)
        if not chunks:
            continue
        ids = [hashlib.md5(f"{path.name}:{i}:{c['text'][:50]}".encode()).hexdigest() for i, c in enumerate(chunks)]
        _collection.upsert(
            ids=ids,
            documents=[c["text"] for c in chunks],
            metadatas=[{"source": c["source"], "section": c["section"], "title": c["title"]} for c in chunks],
        )
        counts[path.name] = len(chunks)
    log.info("ingested %s chunks from %s guides", sum(counts.values()), len(counts))
    return counts


def ensure_ingested() -> None:
    if get_collection().count() == 0:
        ingest()


def search(query: str, k: int = 4, min_score: float = 0.0) -> list[dict[str, Any]]:
    ensure_ingested()
    res = get_collection().query(query_texts=[query], n_results=k)
    out = []
    for doc, meta, dist in zip(res["documents"][0], res["metadatas"][0], res["distances"][0]):
        score = round(1 - float(dist), 3)
        if score < min_score:
            continue
        out.append(
            {
                "text": doc,
                "source": meta["source"],
                "section": meta["section"],
                "title": meta["title"],
                "score": score,
            }
        )
    return out
