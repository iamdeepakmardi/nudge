from __future__ import annotations

import asyncio
import logging
from typing import Any

from app.analyzer import compute_participants, compute_topic_matches, run_llm_analysis
from app.events import publish_ai_complete, publish_ai_failed
from app.repository import (
    fetch_meeting_context,
    mark_meeting_failed,
    persist_to_postgres,
)
from app.verifier import ExistingActionItem, verify_and_deduplicate_actions

logger = logging.getLogger("ai-service")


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
