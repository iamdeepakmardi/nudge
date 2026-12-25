from __future__ import annotations

import asyncio
import logging
from typing import Any

from app.analyzer import compute_participants, compute_topic_matches, run_llm_analysis
from app.config import settings
from app.events import publish_ai_complete, publish_ai_failed
from app.graph import run_analysis_graph
from app.repository import (
    fetch_meeting_context,
    mark_meeting_failed,
    persist_to_postgres,
)
from app.schemas import MeetingAnalysis
from app.verifier import ExistingActionItem, VerificationResult, verify_and_deduplicate_actions

logger = logging.getLogger("ai-service")


def _best_effort_index_embeddings(meeting_id: str, segments: list[dict[str, Any]]) -> int:
    """Chunk, embed, and upsert meeting segments into pgvector without failing the pipeline."""
    if not segments or not getattr(settings, "USE_PGVECTOR", True):
        return 0
    try:
        from app.chunking import chunk_segments  # type: ignore[import-not-found]
        from app.embeddings import get_embedder  # type: ignore[import-not-found]
        from app.repository import upsert_meeting_embeddings  # type: ignore[attr-defined]

        chunks = chunk_segments(meeting_id, segments)
        if not chunks:
            return 0
        embedder = get_embedder()
        texts = [c.content for c in chunks]
        vectors = embedder.embed_texts(texts)
        return upsert_meeting_embeddings(meeting_id, chunks, vectors)
    except Exception as exc:
        logger.warning("Best-effort embedding indexing failed for %s: %s", meeting_id, exc)
        return 0


async def handle_meeting_failure(meeting_id: str, error: str, nc: Any | None = None) -> None:
    try:
        await asyncio.to_thread(mark_meeting_failed, meeting_id)
    except Exception as exc:
        logger.warning("Failed marking meeting %s as failed in Postgres: %s", meeting_id, exc)
    await publish_ai_failed(meeting_id, error, nc=nc)


async def process_meeting(
    meeting_id: str,
    transcript: str,
    segments: list[dict[str, Any]] | None = None,
    nc: Any | None = None,
    output_language: str | None = None,
    template_prompt: str | None = None,
    topic_trackers: list[dict[str, Any]] | None = None,
    existing_action_items: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    if getattr(settings, "USE_LANGGRAPH", True):
        graph_result = await asyncio.to_thread(
            run_analysis_graph,
            meeting_id,
            transcript,
            segments=segments,
            output_language=output_language,
            template_prompt=template_prompt,
            topic_trackers=topic_trackers,
            existing_action_items=existing_action_items,
            analyze_fn=run_llm_analysis,
            verify_fn=verify_and_deduplicate_actions,
            participants_fn=compute_participants,
            topic_matches_fn=compute_topic_matches,
        )
        analysis = MeetingAnalysis(**graph_result["analysis"])
        participants = graph_result["participants"]
        topic_matches = graph_result["topicMatches"]
        verification_report = graph_result["verification"]
        verification = VerificationResult(**verification_report)
    else:
        analysis = await asyncio.to_thread(
            run_llm_analysis,
            transcript,
            output_language=output_language,
            template_prompt=template_prompt,
            segments=segments,
        )
        participants = compute_participants(segments or [])
        topic_matches = compute_topic_matches(segments or [], topic_trackers or [])
        parsed_existing = [
            ExistingActionItem(**item)
            for item in (existing_action_items or [])
            if isinstance(item, dict) and item.get("task")
        ]
        verification = verify_and_deduplicate_actions(
            analysis.action_items,
            transcript,
            segments=segments,
            existing_action_items=parsed_existing,
        )
        verification_report = verification.model_dump()

    try:
        await asyncio.to_thread(
            persist_to_postgres,
            meeting_id,
            analysis,
            participants,
            topic_matches=topic_matches,
        )
    except Exception as exc:
        logger.error("Failed persisting AI results to Postgres for %s: %s", meeting_id, exc)
        raise

    if segments:
        await asyncio.to_thread(_best_effort_index_embeddings, meeting_id, segments)

    context: dict[str, Any] = {}
    try:
        context = await asyncio.to_thread(fetch_meeting_context, meeting_id)
    except Exception as exc:
        logger.warning("Failed fetching meeting context from Postgres: %s", exc)

    summary_text = "\n".join(f"• {s}" for s in analysis.summary)
    payload: dict[str, Any] = {
        "meetingId": meeting_id,
        "summary": summary_text,
        "decisions": analysis.decisions,
        "chapters": [c.model_dump() for c in analysis.chapters],
        "topicMatches": topic_matches,
        "sentimentScore": analysis.sentiment_score,
        "sentimentLabel": analysis.sentiment_label,
        "actionItems": [item.model_dump() for item in analysis.action_items],
        "verifiedActionItems": [item.model_dump() for item in verification.approved_action_items],
        "verificationReport": verification_report["summary"],
        "participants": participants,
        **context,
    }

    await publish_ai_complete(payload, nc=nc)
    return {
        "analysis": analysis.model_dump(),
        "participants": participants,
        "topicMatches": topic_matches,
        "verification": verification_report,
        "summaryText": summary_text,
    }
