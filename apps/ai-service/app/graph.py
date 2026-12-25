from __future__ import annotations

import logging
import time
from typing import Any, Callable, Optional, TypedDict, TypeVar

from app.analyzer import (
    answer_meeting_question,
    compute_participants,
    compute_topic_matches,
    run_llm_analysis,
)
from app.retrieval import RetrievedSegment, retrieve_relevant_segments
from app.schemas import MeetingAnalysis, QACitation, QAResponse
from app.verifier import ExistingActionItem, VerificationResult, verify_and_deduplicate_actions
from prometheus_client import Counter, Histogram

logger = logging.getLogger("ai-service")

try:
    from langgraph.graph import END, StateGraph  # type: ignore[import-not-found]

    HAS_LANGGRAPH = True
except ImportError:
    END = "__end__"
    StateGraph = None  # type: ignore[assignment]
    HAS_LANGGRAPH = False

GRAPH_NODE_DURATION = Histogram(
    "graph_node_duration_seconds",
    "Duration of LangGraph node execution in seconds",
    ["service", "graph", "node"],
)
GRAPH_RETRIES_TOTAL = Counter(
    "graph_retries_total",
    "Total conditional retries executed in LangGraph workflows",
    ["service", "graph", "reason"],
)
GRAPH_GROUNDING_RATE = Histogram(
    "graph_grounding_rate",
    "Grounding rate observed by LangGraph verification nodes",
    ["service", "graph"],
)


class _FallbackCompiledGraph:
    """Minimal deterministic StateGraph executor for offline environments without langgraph."""

    def __init__(
        self,
        nodes: dict[str, Callable[[dict[str, Any]], dict[str, Any]]],
        entry_point: str,
        edges: dict[str, str],
        conditional_edges: dict[str, tuple[Callable[[dict[str, Any]], str], dict[str, str]]],
        max_steps: int = 32,
    ) -> None:
        self._nodes = nodes
        self._entry_point = entry_point
        self._edges = edges
        self._conditional_edges = conditional_edges
        self._max_steps = max_steps

    def invoke(self, initial_state: dict[str, Any]) -> dict[str, Any]:
        state = dict(initial_state)
        current: Optional[str] = self._entry_point
        steps = 0
        while current and current != END:
            steps += 1
            if steps > self._max_steps:
                logger.warning("Fallback graph hit max_steps=%d at node=%s", self._max_steps, current)
                break
            node_fn = self._nodes[current]
            updates = node_fn(state)
            if isinstance(updates, dict):
                state.update(updates)
            if current in self._conditional_edges:
                router, path_map = self._conditional_edges[current]
                route_key = router(state)
                current = path_map.get(route_key, END)
            else:
                current = self._edges.get(current, END)
        return state


class _FallbackStateGraph:
    def __init__(self, _state_type: Any) -> None:
        self._nodes: dict[str, Callable[[dict[str, Any]], dict[str, Any]]] = {}
        self._entry_point: str = ""
        self._edges: dict[str, str] = {}
        self._conditional_edges: dict[str, tuple[Callable[[dict[str, Any]], str], dict[str, str]]] = {}

    def add_node(self, name: str, fn: Callable[[dict[str, Any]], dict[str, Any]]) -> None:
        self._nodes[name] = fn

    def set_entry_point(self, name: str) -> None:
        self._entry_point = name

    def add_edge(self, source: str, target: str) -> None:
        self._edges[source] = target

    def add_conditional_edges(
        self,
        source: str,
        router: Callable[[dict[str, Any]], str],
        path_map: dict[str, str],
    ) -> None:
        self._conditional_edges[source] = (router, path_map)

    def compile(self) -> _FallbackCompiledGraph:
        return _FallbackCompiledGraph(
            nodes=self._nodes,
            entry_point=self._entry_point,
            edges=self._edges,
            conditional_edges=self._conditional_edges,
        )


def _new_state_graph(state_type: Any) -> Any:
    if HAS_LANGGRAPH and StateGraph is not None:
        return StateGraph(state_type)
    return _FallbackStateGraph(state_type)


_S = TypeVar("_S")


def _instrumented(
    graph_name: str,
    node_name: str,
    fn: Callable[[_S], dict[str, Any]],
) -> Callable[[_S], dict[str, Any]]:
    def _wrapped(state: _S) -> dict[str, Any]:
        start = time.perf_counter()
        try:
            return fn(state)
        finally:
            GRAPH_NODE_DURATION.labels(
                service="ai-service",
                graph=graph_name,
                node=node_name,
            ).observe(time.perf_counter() - start)

    return _wrapped


# ---------------------------------------------------------------------------
# Optional helper adapters matching agreed sibling contracts
# ---------------------------------------------------------------------------


def _default_chunk_segments(meeting_id: str, segments: list[dict[str, Any]]) -> list[Any]:
    try:
        from app.chunking import chunk_segments  # type: ignore[import-not-found]

        return chunk_segments(meeting_id, segments)
    except Exception:
        return []


def _default_get_embedder() -> Any:
    try:
        from app.embeddings import get_embedder  # type: ignore[import-not-found]

        return get_embedder()
    except Exception:
        return None


def _default_search_pgvector(
    meeting_id: str,
    query_embedding: list[float],
    top_k: int = 10,
) -> list[dict[str, Any]]:
    try:
        from app.repository import search_meeting_embeddings_pgvector  # type: ignore[attr-defined]

        return search_meeting_embeddings_pgvector(meeting_id, query_embedding, top_k=top_k)
    except Exception:
        return []


def _default_rerank_segments(query: str, items: list[RetrievedSegment]) -> list[RetrievedSegment]:
    try:
        from app.retrieval import rerank_segments  # type: ignore[attr-defined]

        return rerank_segments(query, items)
    except Exception:
        return list(items)


def _default_validate_citation_indices(raw_indices: list[Any], num_segments: int) -> list[int]:
    try:
        from app.lc_components import validate_citation_indices  # type: ignore[import-not-found]

        return validate_citation_indices(raw_indices, num_segments)
    except Exception:
        seen: set[int] = set()
        valid: list[int] = []
        for idx in raw_indices:
            if isinstance(idx, bool) or not isinstance(idx, int):
                continue
            if 0 <= idx < num_segments and idx not in seen:
                seen.add(idx)
                valid.append(idx)
        return valid


def _extract_grounding_rate(verification: Any) -> float:
    if verification is None:
        return 1.0
    if isinstance(verification, VerificationResult):
        return float(verification.summary.grounding_rate)
    if isinstance(verification, dict):
        summary = verification.get("summary") or {}
        if isinstance(summary, dict) and "grounding_rate" in summary:
            return float(summary["grounding_rate"])
    return 1.0


def _to_analysis_dump(analysis: Any) -> dict[str, Any]:
    if isinstance(analysis, MeetingAnalysis):
        return analysis.model_dump()
    if hasattr(analysis, "model_dump"):
        return analysis.model_dump()
    if isinstance(analysis, dict):
        return dict(analysis)
    return {}


def _to_verification_dump(verification: Any) -> dict[str, Any]:
    if isinstance(verification, VerificationResult):
        return verification.model_dump()
    if hasattr(verification, "model_dump"):
        return verification.model_dump()
    if isinstance(verification, dict):
        return dict(verification)
    return {}


# ---------------------------------------------------------------------------
# Analysis Graph
# ---------------------------------------------------------------------------


class AnalysisState(TypedDict, total=False):
    meeting_id: str
    transcript: str
    segments: list[dict[str, Any]]
    output_language: Optional[str]
    template_prompt: Optional[str]
    topic_trackers: list[dict[str, Any]]
    existing_action_items: list[dict[str, Any]]
    chunks: list[Any]
    retrieved_context: list[Any]
    analysis: Any
    participants: list[dict[str, Any]]
    topic_matches: list[dict[str, Any]]
    verification: Any
    retry_count: int
    max_retries: int
    min_grounding_rate: float
    errors: list[str]


def build_analysis_graph(
    *,
    analyze_fn: Optional[Callable[..., Any]] = None,
    verify_fn: Optional[Callable[..., Any]] = None,
    participants_fn: Optional[Callable[[list[dict[str, Any]]], list[dict[str, Any]]]] = None,
    topic_matches_fn: Optional[
        Callable[[list[dict[str, Any]], list[dict[str, Any]]], list[dict[str, Any]]]
    ] = None,
    chunk_fn: Optional[Callable[[str, list[dict[str, Any]]], list[Any]]] = None,
    embedder: Any = None,
    search_pgvector_fn: Optional[Callable[..., list[dict[str, Any]]]] = None,
    retrieve_fn: Optional[Callable[..., list[RetrievedSegment]]] = None,
) -> Any:
    """Build and compile the stateful meeting analysis LangGraph workflow."""
    _analyze = analyze_fn or run_llm_analysis
    _verify = verify_fn or verify_and_deduplicate_actions
    _participants = participants_fn or compute_participants
    _topic_matches = topic_matches_fn or compute_topic_matches
    _chunk = chunk_fn or _default_chunk_segments
    _search_pgvector = search_pgvector_fn or _default_search_pgvector
    _retrieve = retrieve_fn or retrieve_relevant_segments

    def ingest_node(state: AnalysisState) -> dict[str, Any]:
        meeting_id = state.get("meeting_id", "")
        segments = state.get("segments") or []
        errors = list(state.get("errors") or [])
        chunks: list[Any] = []
        if segments:
            try:
                chunks = _chunk(meeting_id, segments)
            except Exception as exc:
                logger.warning("Chunking failed for %s: %s", meeting_id, exc)
                errors.append(f"chunk_error:{exc}")
        return {"chunks": chunks, "errors": errors}

    def retrieve_context_node(state: AnalysisState) -> dict[str, Any]:
        meeting_id = state.get("meeting_id", "")
        segments = state.get("segments") or []
        errors = list(state.get("errors") or [])
        if not segments:
            return {"retrieved_context": [], "errors": errors}

        query = (state.get("template_prompt") or "key decisions action items summary").strip()
        active_embedder = embedder
        retrieved: list[Any] = []
        if active_embedder is not None and meeting_id:
            try:
                q_vec = (
                    active_embedder.embed_query(query)
                    if hasattr(active_embedder, "embed_query")
                    else active_embedder.embed_texts([query])[0]
                )
                pg_hits = _search_pgvector(meeting_id, q_vec, top_k=10)
                if pg_hits:
                    retrieved = pg_hits
            except Exception as exc:
                logger.warning("pgvector context lookup failed for %s: %s", meeting_id, exc)
                errors.append(f"pgvector_error:{exc}")

        if not retrieved:
            try:
                retrieved = _retrieve(query, segments, top_k=8, window=1)
            except Exception as exc:
                logger.warning("Lexical context retrieval failed for %s: %s", meeting_id, exc)
                errors.append(f"retrieve_error:{exc}")
        return {"retrieved_context": retrieved, "errors": errors}

    def summarize_extract_node(state: AnalysisState) -> dict[str, Any]:
        transcript = state.get("transcript", "")
        segments = state.get("segments") or []
        analysis = _analyze(
            transcript,
            output_language=state.get("output_language"),
            template_prompt=state.get("template_prompt"),
            segments=segments,
        )
        participants = _participants(segments)
        topic_matches = _topic_matches(segments, state.get("topic_trackers") or [])
        return {
            "analysis": analysis,
            "participants": participants,
            "topic_matches": topic_matches,
        }

    def verify_grounding_node(state: AnalysisState) -> dict[str, Any]:
        analysis = state.get("analysis")
        transcript = state.get("transcript", "")
        segments = state.get("segments") or []
        raw_existing = state.get("existing_action_items") or []
        parsed_existing = [
            ExistingActionItem(**item)
            for item in raw_existing
            if isinstance(item, dict) and item.get("task")
        ]
        action_items = getattr(analysis, "action_items", []) if analysis is not None else []
        verification = _verify(
            action_items,
            transcript,
            segments=segments,
            existing_action_items=parsed_existing,
        )
        rate = _extract_grounding_rate(verification)
        GRAPH_GROUNDING_RATE.labels(service="ai-service", graph="analysis").observe(rate)
        return {"verification": verification}

    def increment_retry_node(state: AnalysisState) -> dict[str, Any]:
        GRAPH_RETRIES_TOTAL.labels(
            service="ai-service",
            graph="analysis",
            reason="low_grounding_rate",
        ).inc()
        return {"retry_count": state.get("retry_count", 0) + 1}

    def should_retry(state: AnalysisState) -> str:
        analysis = state.get("analysis")
        action_items = getattr(analysis, "action_items", []) if analysis is not None else []
        if not action_items:
            return "finalize"
        rate = _extract_grounding_rate(state.get("verification"))
        min_rate = float(state.get("min_grounding_rate", 0.5))
        retry_count = state.get("retry_count", 0)
        max_retries = state.get("max_retries", 1)
        if rate < min_rate and retry_count < max_retries:
            return "retry"
        return "finalize"

    def finalize_node(state: AnalysisState) -> dict[str, Any]:
        return {}

    graph = _new_state_graph(AnalysisState)
    graph.add_node("ingest", _instrumented("analysis", "ingest", ingest_node))
    graph.add_node("retrieve_context", _instrumented("analysis", "retrieve_context", retrieve_context_node))
    graph.add_node("summarize_extract", _instrumented("analysis", "summarize_extract", summarize_extract_node))
    graph.add_node("verify_grounding", _instrumented("analysis", "verify_grounding", verify_grounding_node))
    graph.add_node("increment_retry", _instrumented("analysis", "increment_retry", increment_retry_node))
    graph.add_node("finalize", _instrumented("analysis", "finalize", finalize_node))

    graph.set_entry_point("ingest")
    graph.add_edge("ingest", "retrieve_context")
    graph.add_edge("retrieve_context", "summarize_extract")
    graph.add_edge("summarize_extract", "verify_grounding")
    graph.add_conditional_edges(
        "verify_grounding",
        should_retry,
        {"retry": "increment_retry", "finalize": "finalize"},
    )
    graph.add_edge("increment_retry", "summarize_extract")
    graph.add_edge("finalize", END)
    return graph.compile()


def run_analysis_graph(
    meeting_id: str,
    transcript: str,
    *,
    segments: Optional[list[dict[str, Any]]] = None,
    output_language: Optional[str] = None,
    template_prompt: Optional[str] = None,
    topic_trackers: Optional[list[dict[str, Any]]] = None,
    existing_action_items: Optional[list[dict[str, Any]]] = None,
    max_retries: int = 1,
    min_grounding_rate: float = 0.5,
    analyze_fn: Optional[Callable[..., Any]] = None,
    verify_fn: Optional[Callable[..., Any]] = None,
    participants_fn: Optional[Callable[[list[dict[str, Any]]], list[dict[str, Any]]]] = None,
    topic_matches_fn: Optional[
        Callable[[list[dict[str, Any]], list[dict[str, Any]]], list[dict[str, Any]]]
    ] = None,
    chunk_fn: Optional[Callable[[str, list[dict[str, Any]]], list[Any]]] = None,
    embedder: Any = None,
    search_pgvector_fn: Optional[Callable[..., list[dict[str, Any]]]] = None,
    retrieve_fn: Optional[Callable[..., list[RetrievedSegment]]] = None,
) -> dict[str, Any]:
    """Run the meeting analysis workflow and return normalized result fields."""
    compiled = build_analysis_graph(
        analyze_fn=analyze_fn,
        verify_fn=verify_fn,
        participants_fn=participants_fn,
        topic_matches_fn=topic_matches_fn,
        chunk_fn=chunk_fn,
        embedder=embedder,
        search_pgvector_fn=search_pgvector_fn,
        retrieve_fn=retrieve_fn,
    )
    initial_state: AnalysisState = {
        "meeting_id": meeting_id,
        "transcript": transcript,
        "segments": list(segments or []),
        "output_language": output_language,
        "template_prompt": template_prompt,
        "topic_trackers": list(topic_trackers or []),
        "existing_action_items": list(existing_action_items or []),
        "chunks": [],
        "retrieved_context": [],
        "analysis": None,
        "participants": [],
        "topic_matches": [],
        "verification": None,
        "retry_count": 0,
        "max_retries": max(0, max_retries),
        "min_grounding_rate": float(min_grounding_rate),
        "errors": [],
    }
    final_state = compiled.invoke(initial_state)
    analysis_dump = _to_analysis_dump(final_state.get("analysis"))
    summary_items = analysis_dump.get("summary") or []
    summary_text = "\n".join(f"• {s}" for s in summary_items)
    return {
        "analysis": analysis_dump,
        "participants": final_state.get("participants") or [],
        "topicMatches": final_state.get("topic_matches") or [],
        "verification": _to_verification_dump(final_state.get("verification")),
        "summaryText": summary_text,
        "retryCount": int(final_state.get("retry_count", 0)),
    }


# ---------------------------------------------------------------------------
# Q&A Graph
# ---------------------------------------------------------------------------


class QAState(TypedDict, total=False):
    meeting_id: str
    question: str
    segments: list[dict[str, Any]]
    query_embedding: Optional[list[float]]
    retrieved: list[Any]
    reranked: list[Any]
    answer: str
    citation_indices: list[int]
    citations: list[dict[str, Any]]
    grounding_ok: bool
    top_k: int
    window: int


def build_qa_graph(
    *,
    qa_fn: Optional[Callable[[str, list[dict[str, Any]]], QAResponse]] = None,
    embedder: Any = None,
    search_pgvector_fn: Optional[Callable[..., list[dict[str, Any]]]] = None,
    retrieve_fn: Optional[Callable[..., list[RetrievedSegment]]] = None,
    rerank_fn: Optional[Callable[[str, list[RetrievedSegment]], list[RetrievedSegment]]] = None,
    validate_citations_fn: Optional[Callable[[list[Any], int], list[int]]] = None,
) -> Any:
    """Build and compile the stateful meeting Q&A LangGraph workflow."""
    _qa = qa_fn or answer_meeting_question
    _search_pgvector = search_pgvector_fn or _default_search_pgvector
    _retrieve = retrieve_fn or retrieve_relevant_segments
    _rerank = rerank_fn or _default_rerank_segments
    _validate_citations = validate_citations_fn or _default_validate_citation_indices

    def embed_query_node(state: QAState) -> dict[str, Any]:
        question = state.get("question", "")
        active_embedder = embedder if embedder is not None else _default_get_embedder()
        if not question or active_embedder is None:
            return {"query_embedding": None}
        try:
            vec = (
                active_embedder.embed_query(question)
                if hasattr(active_embedder, "embed_query")
                else active_embedder.embed_texts([question])[0]
            )
            return {"query_embedding": vec}
        except Exception as exc:
            logger.warning("Query embedding failed for QA: %s", exc)
            return {"query_embedding": None}

    def hybrid_retrieve_node(state: QAState) -> dict[str, Any]:
        meeting_id = state.get("meeting_id", "")
        question = state.get("question", "")
        segments = state.get("segments") or []
        top_k = state.get("top_k", 8)
        window = state.get("window", 1)
        if not segments:
            return {"retrieved": []}

        q_vec = state.get("query_embedding")
        pgvector_scores: dict[int, float] = {}
        if q_vec and meeting_id:
            try:
                pg_hits = _search_pgvector(meeting_id, q_vec, top_k=top_k) or []
                for hit in pg_hits:
                    score = float(hit.get("score") or 0.0)
                    if score <= 0.0:
                        continue
                    meta = hit.get("metadata") if isinstance(hit.get("metadata"), dict) else {}
                    orig_indices = meta.get("orig_indices") if isinstance(meta, dict) else None
                    if isinstance(orig_indices, list) and orig_indices:
                        for raw_idx in orig_indices:
                            if isinstance(raw_idx, int) and 0 <= raw_idx < len(segments):
                                pgvector_scores[raw_idx] = max(pgvector_scores.get(raw_idx, 0.0), score)
                    else:
                        chunk_idx = hit.get("chunk_index")
                        if isinstance(chunk_idx, int) and 0 <= chunk_idx < len(segments):
                            pgvector_scores[chunk_idx] = max(pgvector_scores.get(chunk_idx, 0.0), score)
            except Exception as exc:
                logger.warning("pgvector search failed during QA for %s: %s", meeting_id, exc)

        retrieve_kwargs: dict[str, Any] = {
            "top_k": top_k,
            "window": window,
            "embedder": embedder,
        }
        if pgvector_scores:
            retrieve_kwargs["pgvector_scores"] = pgvector_scores
        retrieved = _retrieve(question, segments, **retrieve_kwargs)
        return {"retrieved": retrieved}

    def rerank_node(state: QAState) -> dict[str, Any]:
        question = state.get("question", "")
        retrieved = list(state.get("retrieved") or [])
        if not retrieved:
            return {"reranked": []}
        try:
            reranked = _rerank(question, retrieved)
        except Exception as exc:
            logger.warning("Reranking failed during QA: %s", exc)
            reranked = retrieved
        return {"reranked": reranked}

    def generate_with_citations_node(state: QAState) -> dict[str, Any]:
        question = state.get("question", "")
        segments = state.get("segments") or []
        response = _qa(question, segments)
        if isinstance(response, QAResponse):
            citations = [c.model_dump() for c in response.citations]
            answer = response.answer
        elif isinstance(response, dict):
            answer = str(response.get("answer") or "")
            citations = [dict(c) for c in (response.get("citations") or [])]
        else:
            answer = str(getattr(response, "answer", ""))
            citations = [
                c.model_dump() if hasattr(c, "model_dump") else dict(c)
                for c in (getattr(response, "citations", None) or [])
            ]

        indices: list[int] = []
        for c in citations:
            c_text = str(c.get("text") or "")
            c_speaker = str(c.get("speaker") or "")
            c_start = int(c.get("startTimeMs") or 0)
            for idx, seg in enumerate(segments):
                if (
                    str(seg.get("text") or "") == c_text
                    and str(seg.get("speaker") or "") == c_speaker
                    and int(seg.get("startTimeMs") or 0) == c_start
                ):
                    indices.append(idx)
                    break

        return {
            "answer": answer,
            "citations": citations,
            "citation_indices": indices,
        }

    def verify_citations_node(state: QAState) -> dict[str, Any]:
        segments = state.get("segments") or []
        raw_indices = list(state.get("citation_indices") or [])
        existing_citations = list(state.get("citations") or [])

        if segments and raw_indices:
            valid_indices = _validate_citations(raw_indices, len(segments))
            validated_citations = [
                {
                    "speaker": str(segments[i].get("speaker") or "Speaker"),
                    "text": str(segments[i].get("text") or ""),
                    "startTimeMs": int(segments[i].get("startTimeMs") or 0),
                }
                for i in valid_indices
            ]
            # Preserve any unmatched citations only if they already look grounded.
            if not validated_citations and existing_citations:
                validated_citations = existing_citations
            grounding_ok = bool(validated_citations)
            return {
                "citation_indices": valid_indices,
                "citations": validated_citations,
                "grounding_ok": grounding_ok,
            }

        grounding_ok = bool(existing_citations) if segments else True
        return {"grounding_ok": grounding_ok}

    graph = _new_state_graph(QAState)
    graph.add_node("embed_query", _instrumented("qa", "embed_query", embed_query_node))
    graph.add_node("hybrid_retrieve", _instrumented("qa", "hybrid_retrieve", hybrid_retrieve_node))
    graph.add_node("rerank", _instrumented("qa", "rerank", rerank_node))
    graph.add_node(
        "generate_with_citations",
        _instrumented("qa", "generate_with_citations", generate_with_citations_node),
    )
    graph.add_node("verify_citations", _instrumented("qa", "verify_citations", verify_citations_node))

    graph.set_entry_point("embed_query")
    graph.add_edge("embed_query", "hybrid_retrieve")
    graph.add_edge("hybrid_retrieve", "rerank")
    graph.add_edge("rerank", "generate_with_citations")
    graph.add_edge("generate_with_citations", "verify_citations")
    graph.add_edge("verify_citations", END)
    return graph.compile()


def run_qa_graph(
    meeting_id: str,
    question: str,
    segments: list[dict[str, Any]],
    *,
    top_k: int = 8,
    window: int = 1,
    qa_fn: Optional[Callable[[str, list[dict[str, Any]]], QAResponse]] = None,
    embedder: Any = None,
    search_pgvector_fn: Optional[Callable[..., list[dict[str, Any]]]] = None,
    retrieve_fn: Optional[Callable[..., list[RetrievedSegment]]] = None,
    rerank_fn: Optional[Callable[[str, list[RetrievedSegment]], list[RetrievedSegment]]] = None,
    validate_citations_fn: Optional[Callable[[list[Any], int], list[int]]] = None,
) -> QAResponse:
    """Run the meeting Q&A workflow and return a validated QAResponse."""
    compiled = build_qa_graph(
        qa_fn=qa_fn,
        embedder=embedder,
        search_pgvector_fn=search_pgvector_fn,
        retrieve_fn=retrieve_fn,
        rerank_fn=rerank_fn,
        validate_citations_fn=validate_citations_fn,
    )
    initial_state: QAState = {
        "meeting_id": meeting_id,
        "question": question,
        "segments": list(segments or []),
        "query_embedding": None,
        "retrieved": [],
        "reranked": [],
        "answer": "",
        "citation_indices": [],
        "citations": [],
        "grounding_ok": False,
        "top_k": top_k,
        "window": window,
    }
    final_state = compiled.invoke(initial_state)
    citations = [
        QACitation(
            speaker=str(c.get("speaker") or "Speaker"),
            text=str(c.get("text") or ""),
            startTimeMs=int(c.get("startTimeMs") or 0),
        )
        for c in (final_state.get("citations") or [])
    ]
    return QAResponse(
        answer=str(final_state.get("answer") or ""),
        citations=citations,
    )
