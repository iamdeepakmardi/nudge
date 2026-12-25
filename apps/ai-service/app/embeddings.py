from __future__ import annotations

import hashlib
import math
import re
from typing import Any, Protocol

from app.config import settings


class Embedder(Protocol):
    """Pluggable dense embedding provider."""

    def embed_texts(self, texts: list[str]) -> list[list[float]]: ...

    def embed_query(self, text: str) -> list[float]: ...


def format_pgvector(values: list[float]) -> str:
    """Validate finite floats and format a dense vector as a pgvector literal `[0.1,0.2,...]`."""
    if not values:
        raise ValueError("Embedding vector must not be empty")
    formatted: list[str] = []
    for i, val in enumerate(values):
        if isinstance(val, bool) or not isinstance(val, (int, float)):
            raise ValueError(f"Embedding value at index {i} must be a finite number")
        fval = float(val)
        if not math.isfinite(fval):
            raise ValueError(f"Embedding value at index {i} is not finite: {val!r}")
        formatted.append(f"{fval:.8g}")
    return "[" + ",".join(formatted) + "]"


def _normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0.0:
        return vec
    return [v / norm for v in vec]


def _feature_tokens(text: str) -> list[tuple[str, float]]:
    cleaned = re.sub(r"\s+", " ", text.lower()).strip()
    if not cleaned:
        return []
    features: list[tuple[str, float]] = []
    words = re.findall(r"[a-z0-9]+", cleaned)
    for w in words:
        if len(w) > 1:
            features.append((f"w:{w}", 1.5))
    if len(cleaned) >= 3:
        for i in range(len(cleaned) - 2):
            features.append((f"c:{cleaned[i : i + 3]}", 0.35))
    else:
        features.append((f"c:{cleaned}", 0.35))
    return features


class LocalHashEmbedder:
    """Deterministic, dependency-free L2-normalized dense vector generator for offline mode/tests."""

    def __init__(self, dim: int = 1536) -> None:
        if dim <= 0:
            raise ValueError("dim must be positive")
        self.dim = dim

    def _embed_one(self, text: str) -> list[float]:
        vec = [0.0] * self.dim
        features = _feature_tokens(text)
        if not features:
            return vec
        for feat, weight in features:
            digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
            idx = int.from_bytes(digest[:4], "big") % self.dim
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            vec[idx] += sign * weight
        return _normalize(vec)

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [self._embed_one(t or "") for t in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._embed_one(text or "")


class OpenAICompatibleEmbedder:
    """Dense embedder backed by an OpenAI-compatible embeddings endpoint."""

    def __init__(
        self,
        api_key: str,
        model: str = "text-embedding-3-small",
        base_url: str = "",
        dim: int = 1536,
    ) -> None:
        from openai import OpenAI

        kwargs: dict[str, Any] = {"api_key": api_key}
        if base_url:
            kwargs["base_url"] = base_url
        self._client = OpenAI(**kwargs)
        self.model = model
        self.dim = dim

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        req: dict[str, Any] = {"model": self.model, "input": texts}
        if self.dim and self.model.startswith("text-embedding-3"):
            req["dimensions"] = self.dim
        resp = self._client.embeddings.create(**req)
        ordered = sorted(resp.data, key=lambda item: item.index)
        return [list(item.embedding) for item in ordered]

    def embed_query(self, text: str) -> list[float]:
        vectors = self.embed_texts([text])
        return vectors[0] if vectors else [0.0] * self.dim


def get_embedder(settings_override: Any = None) -> Embedder:
    """Return OpenAICompatibleEmbedder when EMBEDDING_API_KEY is set, else LocalHashEmbedder."""
    cfg = settings_override if settings_override is not None else settings
    api_key = getattr(cfg, "EMBEDDING_API_KEY", "") or ""
    model = getattr(cfg, "EMBEDDING_MODEL", "text-embedding-3-small") or "text-embedding-3-small"
    base_url = getattr(cfg, "EMBEDDING_BASE_URL", "") or ""
    dim = int(getattr(cfg, "EMBEDDING_DIM", 1536) or 1536)
    if api_key.strip():
        return OpenAICompatibleEmbedder(
            api_key=api_key.strip(),
            model=model,
            base_url=base_url.strip(),
            dim=dim,
        )
    return LocalHashEmbedder(dim=dim)
