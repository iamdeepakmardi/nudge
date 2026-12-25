from __future__ import annotations

import logging
import math
import re
from collections import Counter
from dataclasses import dataclass
from typing import Any, Callable, Protocol

from app.config import settings

logger = logging.getLogger(__name__)

_STOPWORDS = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "could",
        "did", "do", "does", "for", "from", "had", "has", "have", "he", "her",
        "him", "his", "how", "i", "if", "in", "into", "is", "it", "its", "just",
        "me", "my", "no", "not", "of", "on", "or", "our", "out", "she", "so",
        "some", "that", "the", "their", "them", "then", "there", "these", "they",
        "this", "to", "too", "up", "us", "was", "we", "were", "what", "when",
        "where", "which", "who", "will", "with", "would", "you", "your",
    }
)


class Embedder(Protocol):
    """Optional pluggable dense embedder (e.g., OpenAI/Voyage/pgvector)."""

    def embed_texts(self, texts: list[str]) -> list[list[float]]: ...


@dataclass(frozen=True)
class RetrievedSegment:
    orig_index: int
    segment: dict[str, Any]
    rrf_score: float
    bm25_score: float
    char_sim: float
    dense_sim: float = 0.0
    is_context_neighbor: bool = False


def tokenize(text: str) -> list[str]:
    return [
        tok
        for tok in re.findall(r"[a-z0-9]+", text.lower())
        if len(tok) > 1 and tok not in _STOPWORDS
    ]


def _char_ngrams(text: str, n_min: int = 3, n_max: int = 4) -> Counter[str]:
    cleaned = re.sub(r"\s+", " ", text.lower()).strip()
    if not cleaned:
        return Counter()
    counts: Counter[str] = Counter()
    for n in range(n_min, n_max + 1):
        if len(cleaned) < n:
            counts[cleaned] += 1
            continue
        for i in range(len(cleaned) - n + 1):
            counts[cleaned[i : i + n]] += 1
    return counts


def _cosine_counter(a: Counter[str], b: Counter[str]) -> float:
    if not a or not b:
        return 0.0
    dot = sum(val * b[key] for key, val in a.items() if key in b)
    if dot == 0:
        return 0.0
    norm_a = math.sqrt(sum(v * v for v in a.values()))
    norm_b = math.sqrt(sum(v * v for v in b.values()))
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return dot / (norm_a * norm_b)


def _cosine_dense(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return dot / (norm_a * norm_b)


def _bm25_scores(
    query_tokens: list[str],
    docs_tokens: list[list[str]],
    k1: float = 1.5,
    b: float = 0.75,
) -> list[float]:
    n_docs = len(docs_tokens)
    if n_docs == 0 or not query_tokens:
        return [0.0] * n_docs

    avgdl = sum(len(d) for d in docs_tokens) / n_docs or 1.0
    df: Counter[str] = Counter()
    for d in docs_tokens:
        for tok in set(d):
            df[tok] += 1

    scores: list[float] = []
    for d in docs_tokens:
        tf = Counter(d)
        dl = len(d)
        s = 0.0
        for q in query_tokens:
            freq = tf.get(q, 0)
            if freq == 0:
                continue
            doc_freq = df.get(q, 0)
            idf = math.log(((n_docs - doc_freq + 0.5) / (doc_freq + 0.5)) + 1.0)
            denom = freq + k1 * (1.0 - b + b * (dl / avgdl))
            s += idf * ((freq * (k1 + 1.0)) / denom)
        scores.append(s)
    return scores


def _rrf_fuse(rankings: list[list[int]], k: int = 60) -> dict[int, float]:
    fused: dict[int, float] = {}
    for ranking in rankings:
        for rank, doc_idx in enumerate(ranking, start=1):
            fused[doc_idx] = fused.get(doc_idx, 0.0) + (1.0 / (k + rank))
    return fused


def rerank_segments(
    query: str,
    items: list[RetrievedSegment],
) -> list[RetrievedSegment]:
    """Lightweight lexical + token-coverage reranker for retrieved segments."""
    if len(items) <= 1:
        return list(items)

    q_clean = re.sub(r"\s+", " ", query.lower()).strip()
    q_tokens = set(tokenize(query))

    def _score(item: RetrievedSegment) -> tuple[float, float, int]:
        text = f"{item.segment.get('speaker') or ''} {item.segment.get('text') or ''}".strip()
        text_low = re.sub(r"\s+", " ", text.lower()).strip()
        doc_tokens = set(tokenize(text))
        coverage = (len(q_tokens & doc_tokens) / len(q_tokens)) if q_tokens else 0.0
        phrase_bonus = 0.25 if (q_clean and len(q_clean) >= 4 and q_clean in text_low) else 0.0
        base = item.rrf_score * 10.0 + item.dense_sim * 0.5 + item.char_sim * 0.3
        combined = base + coverage * 0.6 + phrase_bonus
        return (-combined, -item.rrf_score, item.orig_index)

    return sorted(items, key=_score)


def _lookup_pgvector_scores(
    meeting_id: str,
    query: str,
    embedder: Embedder | None,
    num_segments: int,
    top_k: int,
) -> dict[int, float]:
    if not meeting_id or not getattr(settings, "USE_PGVECTOR", True) or not settings.DATABASE_URL:
        return {}
    if embedder is None:
        return {}

    try:
        if hasattr(embedder, "embed_query"):
            q_vec = embedder.embed_query(query)  # type: ignore[attr-defined]
        else:
            vecs = embedder.embed_texts([query])
            q_vec = vecs[0] if vecs else []
        if not q_vec:
            return {}
        from app.repository import search_meeting_embeddings_pgvector

        rows = search_meeting_embeddings_pgvector(
            meeting_id=meeting_id,
            query_embedding=q_vec,
            top_k=max(top_k * 2, 10),
        )
    except Exception as exc:
        logger.warning("Skipping pgvector lookup for meeting %s: %s", meeting_id, exc)
        return {}

    scores: dict[int, float] = {}
    for row in rows:
        score = float(row.get("score") or 0.0)
        if score <= 0.0:
            continue
        meta = row.get("metadata") or {}
        orig_indices = meta.get("orig_indices") if isinstance(meta, dict) else None
        if isinstance(orig_indices, list) and orig_indices:
            for idx in orig_indices:
                if isinstance(idx, int) and 0 <= idx < num_segments:
                    scores[idx] = max(scores.get(idx, 0.0), score)
        else:
            cidx = row.get("chunkIndex")
            if isinstance(cidx, int) and 0 <= cidx < num_segments:
                scores[cidx] = max(scores.get(cidx, 0.0), score)
    return scores


def retrieve_relevant_segments(
    query: str,
    segments: list[dict[str, Any]],
    *,
    top_k: int = 8,
    window: int = 1,
    embedder: Embedder | None = None,
    sort_by: str = "chronological",
    pgvector_scores: dict[int, float] | None = None,
    meeting_id: str | None = None,
    reranker: Callable[[str, list[RetrievedSegment]], list[RetrievedSegment]] | None = None,
) -> list[RetrievedSegment]:
    """Hybrid RAG retrieval combining BM25, char n-gram cosine similarity, dense vectors, pgvector, RRF, and optional reranking."""
    if not segments:
        return []

    doc_texts = [
        f"{seg.get('speaker') or ''} {seg.get('text') or ''}".strip()
        for seg in segments
    ]
    q_tokens = tokenize(query)
    docs_tokens = [tokenize(t) for t in doc_texts]
    bm25 = _bm25_scores(q_tokens, docs_tokens)

    q_ngrams = _char_ngrams(query)
    char_sims = [_cosine_counter(q_ngrams, _char_ngrams(t)) for t in doc_texts]

    rankings: list[list[int]] = [
        [i for i in sorted(range(len(segments)), key=lambda i: (-bm25[i], i)) if bm25[i] > 0],
        [i for i in sorted(range(len(segments)), key=lambda i: (-char_sims[i], i)) if char_sims[i] >= 0.05],
    ]

    dense_sims = [0.0] * len(segments)
    if embedder is not None:
        try:
            vectors = embedder.embed_texts([query, *doc_texts])
            if len(vectors) == len(segments) + 1:
                q_vec = vectors[0]
                dense_sims = [_cosine_dense(q_vec, v) for v in vectors[1:]]
                rankings.append(
                    [i for i in sorted(range(len(segments)), key=lambda i: (-dense_sims[i], i)) if dense_sims[i] > 0]
                )
        except Exception as exc:
            logger.warning("Dense embedding retrieval failed, falling back to lexical signals: %s", exc)

    resolved_pgvec = pgvector_scores
    if resolved_pgvec is None and meeting_id:
        resolved_pgvec = _lookup_pgvector_scores(meeting_id, query, embedder, len(segments), top_k)

    if resolved_pgvec:
        pgvec_ranking = [
            idx
            for idx, sc in sorted(resolved_pgvec.items(), key=lambda kv: (-kv[1], kv[0]))
            if 0 <= idx < len(segments) and sc > 0
        ]
        if pgvec_ranking:
            rankings.append(pgvec_ranking)
            for idx in pgvec_ranking:
                dense_sims[idx] = max(dense_sims[idx], resolved_pgvec[idx])

    fused = _rrf_fuse(rankings)
    ranked_pool = list(fused.keys()) if fused else list(range(len(segments)))
    if len(segments) <= top_k:
        top_indices = list(range(len(segments)))
    else:
        top_indices = sorted(
            ranked_pool,
            key=lambda i: (-fused.get(i, 0.0), -(bm25[i] + char_sims[i] + dense_sims[i]), i),
        )[:top_k]
    hit_set = set(top_indices)

    selected: dict[int, bool] = {}
    for idx in top_indices:
        selected[idx] = False
        if window > 0 and len(segments) > top_k:
            for offset in range(-window, window + 1):
                nb = idx + offset
                if 0 <= nb < len(segments) and nb not in selected:
                    selected[nb] = nb not in hit_set

    items = [
        RetrievedSegment(
            orig_index=idx,
            segment=segments[idx],
            rrf_score=round(fused.get(idx, 0.0), 6),
            bm25_score=round(bm25[idx], 4),
            char_sim=round(char_sims[idx], 4),
            dense_sim=round(dense_sims[idx], 4),
            is_context_neighbor=is_neighbor,
        )
        for idx, is_neighbor in selected.items()
    ]

    if reranker is not None:
        items.sort(
            key=lambda r: (-r.rrf_score, -(r.bm25_score + r.char_sim + r.dense_sim), r.orig_index)
        )
        items = reranker(query, items)
        if sort_by == "chronological":
            items.sort(key=lambda r: r.orig_index)
        return items

    if sort_by == "relevance":
        items.sort(
            key=lambda r: (-r.rrf_score, -(r.bm25_score + r.char_sim + r.dense_sim), r.orig_index)
        )
    else:
        items.sort(key=lambda r: r.orig_index)
    return items
