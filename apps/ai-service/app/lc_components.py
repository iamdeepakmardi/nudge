from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from typing import Any, Optional, Sequence, TypeVar

from app.config import settings
from app.retrieval import Embedder, retrieve_relevant_segments
from openai import OpenAI
from prometheus_client import Counter, Histogram
from pydantic import BaseModel, ConfigDict, ValidationError

TModel = TypeVar("TModel", bound=BaseModel)

GROQ_BASE_URL = "https://api.groq.com/openai/v1"
DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b"
SERVICE_NAME = "ai-service"

# ---------------------------------------------------------------------------
# Prometheus metrics (registered once at module import)
# ---------------------------------------------------------------------------

LC_CALL_DURATION = Histogram(
    "lc_call_duration_seconds",
    "Latency of LangChain/Groq LLM invocations in seconds",
    ["service", "operation", "backend"],
)
LC_TOKENS_USED = Counter(
    "lc_tokens_used_total",
    "Total LLM tokens consumed by LangChain/Groq invocations",
    ["service", "model", "kind"],
)
LC_GUARDRAIL_FAILURES = Counter(
    "lc_guardrail_failures_total",
    "Total guardrail validation failures or dropped citation indices",
    ["service", "operation", "reason"],
)

# ---------------------------------------------------------------------------
# Optional LangChain imports with offline Python 3.9 fallbacks
# ---------------------------------------------------------------------------

try:
    from langchain_core.documents import Document  # type: ignore[import-not-found]
    from langchain_core.embeddings import Embeddings  # type: ignore[import-not-found]
    from langchain_core.prompts import ChatPromptTemplate  # type: ignore[import-not-found]
    from langchain_core.retrievers import BaseRetriever  # type: ignore[import-not-found]

    LANGCHAIN_AVAILABLE = True
except ImportError:
    LANGCHAIN_AVAILABLE = False
    ChatPromptTemplate = None  # type: ignore[assignment]

    @dataclass
    class Document:  # type: ignore[no-redef]
        page_content: str
        metadata: dict[str, Any] = field(default_factory=dict)

    class Embeddings:  # type: ignore[no-redef]
        """Minimal LangChain-compatible Embeddings base class."""

        def embed_documents(self, texts: list[str]) -> list[list[float]]:
            raise NotImplementedError

        def embed_query(self, text: str) -> list[float]:
            raise NotImplementedError

    class BaseRetriever:  # type: ignore[no-redef]
        """Minimal LangChain-compatible BaseRetriever base class."""

        def _get_relevant_documents(self, query: str) -> list[Document]:
            raise NotImplementedError

        def get_relevant_documents(self, query: str) -> list[Document]:
            return self._get_relevant_documents(query)

        def invoke(self, query: str) -> list[Document]:
            return self._get_relevant_documents(query)


try:
    from langchain_openai import ChatOpenAI  # type: ignore[import-not-found]

    LANGCHAIN_OPENAI_AVAILABLE = True
except ImportError:
    LANGCHAIN_OPENAI_AVAILABLE = False
    ChatOpenAI = None  # type: ignore[assignment]


# ---------------------------------------------------------------------------
# Errors & grounding guardrails
# ---------------------------------------------------------------------------


class GuardrailValidationError(ValueError):
    """Raised when structured LLM output fails JSON or schema guardrails."""


def validate_json_schema(
    data: Any,
    schema: type[TModel],
    *,
    service: str = SERVICE_NAME,
    operation: str = "structured_call",
) -> TModel:
    """Validate raw JSON text, dict, or model instance against a Pydantic schema."""
    if isinstance(data, schema):
        return data

    payload: Any = data
    if isinstance(data, str):
        try:
            payload = json.loads(data)
        except json.JSONDecodeError as exc:
            LC_GUARDRAIL_FAILURES.labels(
                service=service, operation=operation, reason="malformed_json"
            ).inc()
            raise GuardrailValidationError(
                f"Malformed JSON from LLM during {operation}: {exc}"
            ) from exc

    if not isinstance(payload, dict):
        LC_GUARDRAIL_FAILURES.labels(
            service=service, operation=operation, reason="non_object_json"
        ).inc()
        raise GuardrailValidationError(
            f"Expected JSON object for {schema.__name__} during {operation}"
        )

    try:
        return schema.model_validate(payload)
    except (ValidationError, TypeError, ValueError) as exc:
        LC_GUARDRAIL_FAILURES.labels(
            service=service, operation=operation, reason="schema_validation_failed"
        ).inc()
        raise GuardrailValidationError(
            f"Schema validation failed for {schema.__name__} during {operation}: {exc}"
        ) from exc


def validate_citation_indices(
    raw_indices: Any,
    num_segments: int,
    *,
    service: str = SERVICE_NAME,
    operation: str = "qa",
) -> list[int]:
    """Deduplicate citation indices and drop non-integer or out-of-range values."""
    if raw_indices is None:
        return []
    if not isinstance(raw_indices, (list, tuple, set)):
        LC_GUARDRAIL_FAILURES.labels(
            service=service, operation=operation, reason="invalid_citation_container"
        ).inc()
        return []

    seen: set[int] = set()
    valid: list[int] = []
    for item in raw_indices:
        if isinstance(item, bool) or not isinstance(item, int):
            LC_GUARDRAIL_FAILURES.labels(
                service=service, operation=operation, reason="invalid_citation_type"
            ).inc()
            continue
        if item < 0 or item >= num_segments:
            LC_GUARDRAIL_FAILURES.labels(
                service=service, operation=operation, reason="citation_out_of_range"
            ).inc()
            continue
        if item not in seen:
            seen.add(item)
            valid.append(item)
    return valid


# ---------------------------------------------------------------------------
# Prompt template builders
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class _FallbackChatMessage:
    role: str
    content: str

    @property
    def type(self) -> str:
        if self.role == "user":
            return "human"
        if self.role == "assistant":
            return "ai"
        return self.role


class _FallbackChatPromptTemplate:
    """Lightweight ChatPromptTemplate-compatible wrapper for offline environments."""

    def __init__(self, messages: Sequence[tuple[str, str]]) -> None:
        self._messages = list(messages)

    @classmethod
    def from_messages(cls, messages: Sequence[tuple[str, str]]) -> _FallbackChatPromptTemplate:
        return cls(messages)

    def format_messages(self, **kwargs: Any) -> list[_FallbackChatMessage]:
        formatted: list[_FallbackChatMessage] = []
        for role, template in self._messages:
            formatted.append(_FallbackChatMessage(role=role, content=template.format(**kwargs)))
        return formatted


def _make_chat_prompt(messages: Sequence[tuple[str, str]]) -> Any:
    if LANGCHAIN_AVAILABLE and ChatPromptTemplate is not None:
        return ChatPromptTemplate.from_messages(list(messages))
    return _FallbackChatPromptTemplate.from_messages(messages)


_ANALYSIS_SYSTEM_PROMPT = (
    "Return valid JSON with ALL of these exact keys: "
    '"summary" (string[]), "decisions" (string[]), '
    '"action_items" (array of {{ "owner": string, "task": string, "deadline": string }}), '
    '"chapters" (array of {{ "title": string, "summary": string, "startTimeMs": int, "endTimeMs": int }}), '
    '"sentiment_score" (float between -1.0 and 1.0), '
    '"sentiment_label" ("positive" | "neutral" | "negative" | "mixed"). '
    "Rules: "
    "(1) Always include decisions and action_items keys, using [] if none exist. "
    "(2) Mid-meeting reversals: only include the FINAL agreed decision/task, never superseded proposals. "
    "(3) Implicit ownership/handoffs: assign each action item to the speaker who actually accepted responsibility, not whoever originally raised it. "
    "(4) Brainstorms/no-decision calls: return [] for decisions and action_items if no firm commitments were made—never invent follow-up tasks from casual ideas or 'sleep on it'. "
    "(5) Stay strictly grounded in the transcript."
    "{template_instruction}{lang_instruction}"
)

_QA_SYSTEM_PROMPT = (
    "Answer the user's question using ONLY the provided numbered transcript segments. "
    'Return valid JSON with keys: "answer" (string) and "citation_indices" (int[], '
    "indices of the supporting segments). If the transcript does not contain the answer, say so."
)


def build_analysis_prompt() -> Any:
    """Build a ChatPromptTemplate enforcing strict JSON keys for MeetingAnalysis."""
    return _make_chat_prompt(
        [
            ("system", _ANALYSIS_SYSTEM_PROMPT),
            ("user", "{transcript}"),
        ]
    )


def build_qa_prompt() -> Any:
    """Build a ChatPromptTemplate requiring grounded Q&A with citation_indices."""
    return _make_chat_prompt(
        [
            ("system", _QA_SYSTEM_PROMPT),
            ("user", "Transcript segments:\n{context}\n\nQuestion: {question}"),
        ]
    )


# ---------------------------------------------------------------------------
# Hybrid RAG retriever & embeddings adapter
# ---------------------------------------------------------------------------


def _to_documents(retrieved: Sequence[Any]) -> list[Document]:
    docs: list[Document] = []
    for item in retrieved:
        seg = item.segment or {}
        speaker = str(seg.get("speaker") or "Speaker")
        text = str(seg.get("text") or "")
        page_content = f"{speaker}: {text}".strip() if speaker else text
        metadata = {
            "orig_index": item.orig_index,
            "speaker": speaker,
            "startTimeMs": int(seg.get("startTimeMs") or 0),
            "rrf_score": item.rrf_score,
            "bm25_score": item.bm25_score,
            "char_sim": item.char_sim,
            "dense_sim": item.dense_sim,
            "is_context_neighbor": item.is_context_neighbor,
        }
        docs.append(Document(page_content=page_content, metadata=metadata))
    return docs


if LANGCHAIN_AVAILABLE:

    class HybridMeetingRetriever(BaseRetriever):  # type: ignore[no-redef]
        """LangChain BaseRetriever wrapping Motivecho's hybrid BM25 + char + dense RAG."""

        model_config = ConfigDict(arbitrary_types_allowed=True)

        segments: list[dict[str, Any]]
        top_k: int = 8
        window: int = 1
        embedder: Optional[Any] = None
        sort_by: str = "chronological"

        def _get_relevant_documents(self, query: str, *, run_manager: Any = None) -> list[Document]:
            retrieved = retrieve_relevant_segments(
                query,
                self.segments,
                top_k=self.top_k,
                window=self.window,
                embedder=self.embedder,
                sort_by=self.sort_by,
            )
            return _to_documents(retrieved)

else:

    class HybridMeetingRetriever(BaseRetriever):  # type: ignore[no-redef]
        """Lightweight BaseRetriever-compatible wrapper for Motivecho's hybrid RAG."""

        def __init__(
            self,
            segments: list[dict[str, Any]],
            *,
            top_k: int = 8,
            window: int = 1,
            embedder: Optional[Embedder] = None,
            sort_by: str = "chronological",
        ) -> None:
            self.segments = segments
            self.top_k = top_k
            self.window = window
            self.embedder = embedder
            self.sort_by = sort_by

        def _get_relevant_documents(self, query: str) -> list[Document]:
            retrieved = retrieve_relevant_segments(
                query,
                self.segments,
                top_k=self.top_k,
                window=self.window,
                embedder=self.embedder,
                sort_by=self.sort_by,
            )
            return _to_documents(retrieved)


class MeetingEmbeddingsAdapter(Embeddings):
    """LangChain Embeddings adapter wrapping Motivecho's pluggable Embedder."""

    def __init__(self, embedder: Optional[Embedder] = None) -> None:
        self._embedder = embedder

    def _get_embedder(self) -> Embedder:
        if self._embedder is None:
            from app.embeddings import get_embedder  # type: ignore[import-not-found]

            self._embedder = get_embedder()
        return self._embedder

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        return self._get_embedder().embed_texts(texts)

    def embed_query(self, text: str) -> list[float]:
        embedder = self._get_embedder()
        embed_query_fn = getattr(embedder, "embed_query", None)
        if callable(embed_query_fn):
            return embed_query_fn(text)
        vectors = embedder.embed_texts([text])
        return vectors[0] if vectors else []


# ---------------------------------------------------------------------------
# Groq OpenAI-compatible structured LLM wrapper
# ---------------------------------------------------------------------------


def _normalize_messages(prompt_messages: Sequence[Any]) -> list[dict[str, str]]:
    role_map = {"human": "user", "ai": "assistant", "system": "system", "user": "user", "assistant": "assistant"}
    normalized: list[dict[str, str]] = []
    for msg in prompt_messages:
        if isinstance(msg, dict):
            role = role_map.get(str(msg.get("role") or "user"), "user")
            normalized.append({"role": role, "content": str(msg.get("content") or "")})
        elif isinstance(msg, tuple) and len(msg) == 2:
            role = role_map.get(str(msg[0]), "user")
            normalized.append({"role": role, "content": str(msg[1])})
        else:
            raw_role = getattr(msg, "role", None) or getattr(msg, "type", "user")
            role = role_map.get(str(raw_role), "user")
            normalized.append({"role": role, "content": str(getattr(msg, "content", ""))})
    return normalized


class GroqStructuredLLM:
    """Structured-output client targeting Groq's OpenAI-compatible endpoint.

    Uses ``langchain_openai.ChatOpenAI(...).with_structured_output(schema)`` when
    available, falling back cleanly to OpenAI-compatible JSON completion plus
    Pydantic validation in offline/minimal environments.
    """

    def __init__(
        self,
        *,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
        base_url: str = GROQ_BASE_URL,
        timeout: float = 60.0,
        temperature: float = 0.0,
        client: Any = None,
        use_langchain: bool = True,
        service: str = SERVICE_NAME,
    ) -> None:
        self.api_key = settings.GROQ_API_KEY if api_key is None else api_key
        self.model = model or settings.GROQ_MODEL or DEFAULT_GROQ_MODEL
        self.base_url = base_url
        self.timeout = timeout
        self.temperature = temperature
        self.service = service
        self._use_langchain = bool(
            use_langchain and LANGCHAIN_OPENAI_AVAILABLE and client is None and self.api_key
        )
        self._client = client
        self._lc_chat: Any = None

    def _get_lc_chat(self) -> Any:
        if self._lc_chat is None and LANGCHAIN_OPENAI_AVAILABLE and ChatOpenAI is not None:
            self._lc_chat = ChatOpenAI(
                api_key=self.api_key,
                base_url=self.base_url,
                model=self.model,
                timeout=self.timeout,
                temperature=self.temperature,
            )
        return self._lc_chat

    def _get_openai_client(self) -> Any:
        if self._client is None:
            if not self.api_key:
                raise RuntimeError("GROQ_API_KEY is not configured")
            self._client = OpenAI(
                api_key=self.api_key,
                base_url=self.base_url,
                timeout=self.timeout,
            )
        return self._client

    def _record_usage(self, resp: Any) -> None:
        usage = getattr(resp, "usage", None)
        if usage is not None:
            prompt_tokens = getattr(usage, "prompt_tokens", 0) or 0
            completion_tokens = getattr(usage, "completion_tokens", 0) or 0
        else:
            usage_meta = getattr(resp, "usage_metadata", None)
            if isinstance(usage_meta, dict):
                prompt_tokens = usage_meta.get("input_tokens", 0) or 0
                completion_tokens = usage_meta.get("output_tokens", 0) or 0
            else:
                return
        if prompt_tokens:
            LC_TOKENS_USED.labels(
                service=self.service, model=self.model, kind="prompt"
            ).inc(prompt_tokens)
        if completion_tokens:
            LC_TOKENS_USED.labels(
                service=self.service, model=self.model, kind="completion"
            ).inc(completion_tokens)

    def invoke_structured(
        self,
        prompt_messages: Sequence[Any],
        schema: type[TModel],
        *,
        operation: str = "structured_call",
    ) -> TModel:
        """Invoke Groq and return a schema-validated Pydantic model instance."""
        backend = "langchain_openai" if self._use_langchain else "openai_compat"
        start = time.perf_counter()
        try:
            if self._use_langchain:
                structured = self._get_lc_chat().with_structured_output(
                    schema, include_raw=True
                )
                result = structured.invoke(list(prompt_messages))
                if isinstance(result, dict):
                    raw_msg = result.get("raw")
                    if raw_msg is not None:
                        self._record_usage(raw_msg)
                    parsing_error = result.get("parsing_error")
                    if parsing_error is not None:
                        LC_GUARDRAIL_FAILURES.labels(
                            service=self.service,
                            operation=operation,
                            reason="schema_validation_failed",
                        ).inc()
                        raise GuardrailValidationError(
                            f"Structured output parsing failed during {operation}: {parsing_error}"
                        )
                    parsed = result.get("parsed")
                else:
                    parsed = result
                return validate_json_schema(
                    parsed, schema, service=self.service, operation=operation
                )

            messages = _normalize_messages(prompt_messages)
            resp = self._get_openai_client().chat.completions.create(
                model=self.model,
                messages=messages,
                temperature=self.temperature,
                response_format={"type": "json_object"},
            )
            self._record_usage(resp)
            content = resp.choices[0].message.content if resp.choices else None
            return validate_json_schema(
                content, schema, service=self.service, operation=operation
            )
        finally:
            elapsed = max(0.0, time.perf_counter() - start)
            LC_CALL_DURATION.labels(
                service=self.service, operation=operation, backend=backend
            ).observe(elapsed)
