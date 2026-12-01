import asyncio
import json
from typing import Any, Dict, List, Optional
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import nats
import psycopg2

from config import capture_backend_error, db, settings


def sanitize_pg_dsn(dsn: str) -> str:
    """Strips Prisma-specific query parameters (e.g. pgbouncer) unsupported by libpq/psycopg2."""
    parts = urlsplit(dsn)
    if not parts.query:
        return dsn
    blocked = {"pgbouncer", "connection_limit", "pool_timeout", "schema"}
    kept = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k not in blocked]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(kept), parts.fragment))


def sync_segments_to_postgres_sync(
    meeting_id: str,
    segments: List[Dict[str, Any]],
    recording_key: Optional[str] = None,
    recording_url: Optional[str] = None,
) -> None:
    if not settings.DATABASE_URL:
        return
    conn = psycopg2.connect(sanitize_pg_dsn(settings.DATABASE_URL))
    try:
        with conn:
            with conn.cursor() as cur:
                if segments:
                    cur.execute(
                        'DELETE FROM "TranscriptSegment" WHERE "meetingId" = %s', (meeting_id,)
                    )
                    for seg in segments:
                        cur.execute(
                            """
                            INSERT INTO "TranscriptSegment"
                              ("id", "meetingId", "speaker", "text", "startTimeMs", "endTimeMs", "confidence", "isFinal", "createdAt")
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, NOW())
                            """,
                            (
                                seg["id"],
                                meeting_id,
                                seg["speaker"],
                                seg["text"],
                                int(seg.get("startTimeMs", 0)),
                                int(seg.get("endTimeMs", 0)),
                                float(seg.get("confidence", 0.95)),
                                bool(seg.get("isFinal", True)),
                            ),
                        )
                if recording_key and recording_url:
                    cur.execute(
                        'UPDATE "Meeting" SET "recordingKey" = %s, "recordingUrl" = %s WHERE "id" = %s',
                        (recording_key, recording_url, meeting_id),
                    )
    finally:
        conn.close()


async def save_and_publish_segments(
    meeting_id: str,
    segments: List[dict[str, Any]],
    stream_delay_s: float = 0.0,
    recording_key: Optional[str] = None,
    recording_url: Optional[str] = None,
) -> None:
    # Copy dicts so Motor's insert_many adding _id: ObjectId(...) never mutates our response/NATS dicts
    try:
        if segments:
            await db.transcripts.delete_many({"meetingId": meeting_id})
            await db.transcripts.insert_many([dict(seg) for seg in segments])
    except Exception as exc:
        capture_backend_error("mongo_save", exc, meetingId=meeting_id)

    try:
        await asyncio.to_thread(
            sync_segments_to_postgres_sync,
            meeting_id,
            segments,
            recording_key,
            recording_url,
        )
    except Exception as exc:
        capture_backend_error("postgres_sync", exc, meetingId=meeting_id)

    try:
        nc = await nats.connect(settings.NATS_URL)
        for seg in segments:
            await nc.publish("transcript.chunk", json.dumps(seg).encode())
            if stream_delay_s > 0:
                await asyncio.sleep(stream_delay_s)
        complete_payload: Dict[str, Any] = {"meetingId": meeting_id, "segments": segments}
        if recording_url:
            complete_payload["recordingUrl"] = recording_url
        if recording_key:
            complete_payload["recordingKey"] = recording_key
        await nc.publish("transcript.complete", json.dumps(complete_payload).encode())
        await nc.flush()
        await nc.close()
    except Exception as exc:
        capture_backend_error("nats_publish", exc, meetingId=meeting_id)
