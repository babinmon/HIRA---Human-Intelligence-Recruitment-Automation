"""
HIRA ACIE — RAG Engine
======================
Responsibilities:
  1. Build (once) a FAISS flat-IP index over a representative sample of the
     HR interview question dataset.
  2. Persist the index + metadata to disk so subsequent runs load instantly.
  3. Expose retrieve(query, filters) → list[dict] for the question engine.

Design notes:
  - We embed the concatenation of  question + category + keywords  so that a
    semantic query like "how do you handle conflict" finds relevant rows even
    when the exact words differ.
  - Filters (category, difficulty, experience) are applied post-retrieval on
    the top-K*4 candidates, then the best K are returned.
  - The index is built from INDEX_SAMPLE_SIZE rows (default 50 000), which
    gives excellent coverage while keeping build time under ~2 minutes and
    memory under 200 MB.
"""

from __future__ import annotations

import os
import pickle
import random
import time
from typing import Any

import faiss
import ijson
import numpy as np
from sentence_transformers import SentenceTransformer

import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from config import (
    DATASET_PATH,
    EMBEDDING_DIM,
    EMBEDDING_MODEL,
    INDEX_PATH,
    INDEX_SAMPLE_SIZE,
    METADATA_PATH,
    RAG_TOP_K,
)


# ── helpers ───────────────────────────────────────────────────────────────────

def _record_to_text(rec: dict) -> str:
    """Produce the text we embed for a dataset record."""
    kw = " ".join(rec.get("keywords", []))
    return f"{rec['question']} {rec.get('category', '')} {kw}".strip()


# ── public API ────────────────────────────────────────────────────────────────

class RAGEngine:
    """Semantic retrieval engine backed by FAISS + SentenceTransformer."""

    def __init__(self) -> None:
        self._model: SentenceTransformer | None = None
        self._index: faiss.IndexFlatIP | None = None
        self._meta: list[dict] = []
        self._ready = False

    # ── initialisation ────────────────────────────────────────────────────────

    def load_or_build(self, force_rebuild: bool = False) -> None:
        """Load index from disk, or build it from the dataset if missing."""
        if not force_rebuild and os.path.exists(INDEX_PATH) and os.path.exists(METADATA_PATH):
            self._load()
        else:
            self._build()
        self._ready = True

    def _load(self) -> None:
        print("[RAG] Loading existing FAISS index …", flush=True)
        self._index = faiss.read_index(INDEX_PATH)
        with open(METADATA_PATH, "rb") as fh:
            self._meta = pickle.load(fh)
        self._model = SentenceTransformer(EMBEDDING_MODEL)
        print(f"[RAG] Index loaded — {self._index.ntotal:,} vectors.", flush=True)

    def _build(self) -> None:
        print(f"[RAG] Building index from {INDEX_SAMPLE_SIZE:,} sampled records …", flush=True)
        t0 = time.time()

        # ── 1. reservoir-sample the dataset ──────────────────────────────────
        records: list[dict] = []
        with open(DATASET_PATH, "rb") as fh:
            for i, item in enumerate(ijson.items(fh, "item")):
                if len(records) < INDEX_SAMPLE_SIZE:
                    records.append(item)
                else:
                    # reservoir sampling — gives uniform random sample
                    j = random.randint(0, i)
                    if j < INDEX_SAMPLE_SIZE:
                        records[j] = item

        print(f"[RAG] Sampled {len(records):,} records in {time.time()-t0:.1f}s", flush=True)

        # ── 2. embed ──────────────────────────────────────────────────────────
        self._model = SentenceTransformer(EMBEDDING_MODEL)
        texts = [_record_to_text(r) for r in records]

        print("[RAG] Embedding …", flush=True)
        t1 = time.time()
        vecs: np.ndarray = self._model.encode(
            texts,
            batch_size=256,
            show_progress_bar=True,
            convert_to_numpy=True,
            normalize_embeddings=True,   # cosine via inner-product
        )
        print(f"[RAG] Embedded {len(vecs):,} vectors in {time.time()-t1:.1f}s", flush=True)

        # ── 3. build FAISS flat IP index ──────────────────────────────────────
        self._index = faiss.IndexFlatIP(EMBEDDING_DIM)
        self._index.add(vecs.astype(np.float32))

        # ── 4. persist ────────────────────────────────────────────────────────
        faiss.write_index(self._index, INDEX_PATH)
        self._meta = records
        with open(METADATA_PATH, "wb") as fh:
            pickle.dump(self._meta, fh, protocol=pickle.HIGHEST_PROTOCOL)

        print(
            f"[RAG] Index built & saved — {self._index.ntotal:,} vectors "
            f"in {time.time()-t0:.1f}s total.",
            flush=True,
        )

    # ── retrieval ─────────────────────────────────────────────────────────────

    def retrieve(
        self,
        query: str,
        *,
        category: str | None = None,
        difficulty: str | None = None,
        experience: str | None = None,
        top_k: int = RAG_TOP_K,
        exclude_questions: set[str] | None = None,
    ) -> list[dict]:
        """
        Return up to *top_k* records semantically closest to *query*.

        Post-retrieval filters are applied on top-K*8 candidates so that
        the filter doesn't starve the result set.
        """
        if not self._ready:
            raise RuntimeError("RAGEngine not initialised — call load_or_build() first.")

        # embed query
        q_vec = self._model.encode(
            [query],
            convert_to_numpy=True,
            normalize_embeddings=True,
        ).astype(np.float32)

        # search for more candidates than needed so filters have room
        fetch_k = min(top_k * 8, self._index.ntotal)
        scores, indices = self._index.search(q_vec, fetch_k)

        results: list[dict] = []
        seen_questions: set[str] = exclude_questions or set()

        for score, idx in zip(scores[0], indices[0]):
            if len(results) >= top_k:
                break
            if idx < 0 or idx >= len(self._meta):
                continue

            rec = self._meta[idx]
            q_text = rec.get("question", "")

            # dedup
            if q_text in seen_questions:
                continue

            # optional filters
            if category and rec.get("category", "").lower() != category.lower():
                continue
            if difficulty and rec.get("difficulty", "").lower() != difficulty.lower():
                continue
            if experience and rec.get("experience", "").lower() != experience.lower():
                continue

            result = dict(rec)
            result["_score"] = float(score)
            results.append(result)
            seen_questions.add(q_text)

        return results

    def retrieve_by_category(
        self,
        category: str,
        difficulty: str = "Medium",
        top_k: int = RAG_TOP_K,
        exclude_questions: set[str] | None = None,
    ) -> list[dict]:
        """Convenience wrapper — retrieves by category + difficulty."""
        return self.retrieve(
            query=category,
            category=category,
            difficulty=difficulty,
            top_k=top_k,
            exclude_questions=exclude_questions,
        )

    # ── properties ────────────────────────────────────────────────────────────

    @property
    def is_ready(self) -> bool:
        return self._ready

    @property
    def index_size(self) -> int:
        return self._index.ntotal if self._index else 0


# ── module-level singleton (lazy init) ───────────────────────────────────────

_engine: RAGEngine | None = None


def get_engine() -> RAGEngine:
    """Return the module-level singleton, initialising if necessary."""
    global _engine
    if _engine is None:
        _engine = RAGEngine()
        _engine.load_or_build()
    return _engine


# ── quick smoke-test ──────────────────────────────────────────────────────────

if __name__ == "__main__":
    engine = get_engine()
    print("\n--- Sample retrieval: 'conflict with a colleague' ---")
    for r in engine.retrieve("conflict with a colleague", top_k=3):
        print(f"  [{r['difficulty']}] {r['question']}  (score={r['_score']:.3f})")

    print("\n--- Category retrieval: Leadership / Hard ---")
    for r in engine.retrieve_by_category("Leadership", difficulty="Hard", top_k=3):
        print(f"  [{r['difficulty']}] {r['question']}  (score={r['_score']:.3f})")
