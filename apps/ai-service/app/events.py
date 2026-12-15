from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

import nats
from app.config import settings

logger = logging.getLogger("ai-service")


async def publish_nats_event(
    subject: str,
    payload: dict[str, Any],
    nc: Any | None = None,
    raise_on_error: bool = False,
) -> None:
    try:
        data = json.dumps(payload).encode()
        if nc is not None:
            await nc.publish(subject, data)
            await nc.flush()
        else:
            conn = await nats.connect(settings.NATS_URL)
            try:
                await conn.publish(subject, data)
                await conn.flush()
            finally:
                await conn.close()
    except Exception as exc:
        logger.warning("Failed publishing NATS event %s: %s", subject, exc)
        if raise_on_error:
            raise


async def publish_ai_complete(payload: dict[str, Any], nc: Any | None = None) -> None:
    await publish_nats_event("ai.complete", payload, nc=nc, raise_on_error=True)


async def publish_ai_failed(meeting_id: str, error: str, nc: Any | None = None) -> None:
    await publish_nats_event("ai.failed", {"meetingId": meeting_id, "error": error}, nc=nc)


async def process_nats_message(
    msg: Any, on_transcript_complete: Any, on_failure: Any, nc: Any | None = None
) -> None:
    meeting_id = None
    try:
        data = json.loads(msg.data.decode())
        meeting_id = data.get("meetingId")
        segments = data.get("segments") or []
        transcript = (
            data.get("transcript")
            or "\n".join(
                f"{s.get('speaker', 'Speaker')}: {s.get('text', '')}" for s in segments
            ).strip()
        )
        if meeting_id and transcript:
            await on_transcript_complete(meeting_id, transcript, segments, nc=nc)
        elif meeting_id:
            await on_failure(meeting_id, "Empty transcript received for AI analysis", nc=nc)
    except Exception as exc:
        logger.warning("Error processing transcript.complete message: %s", exc)
        if meeting_id:
            await on_failure(meeting_id, str(exc), nc=nc)


async def nats_subscriber_loop(on_transcript_complete: Any, on_failure: Any) -> None:
    while True:
        nc = None
        try:
            nc = await nats.connect(settings.NATS_URL)
            sub = await nc.subscribe("transcript.complete", queue="ai-workers")
            logger.info("Connected to NATS and subscribed to transcript.complete (queue=ai-workers)")
            async for msg in sub.messages:
                await process_nats_message(msg, on_transcript_complete, on_failure, nc=nc)
        except Exception as exc:
            logger.warning("NATS subscriber loop disconnected (%s); retrying in 3s", exc)
            await asyncio.sleep(3)
        finally:
            if nc is not None:
                try:
                    await nc.close()
                except Exception:
                    pass
