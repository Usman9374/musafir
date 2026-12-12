"""Load knowledge/guides/*.md into ChromaDB.  Run: python -m scripts.ingest_knowledge"""
from app.memory.vector_store import ingest

if __name__ == "__main__":
    counts = ingest()
    for name, n in counts.items():
        print(f"{name:40s} {n} chunks")
    print(f"total: {sum(counts.values())} chunks")
