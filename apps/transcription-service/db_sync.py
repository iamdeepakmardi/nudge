from __future__ import annotations

import asyncio
import json
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import nats
import psycopg2  # type: ignore[import-untyped]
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
    segments: list[dict[str, Any]],
    recording_key: str | None = None,
    recording_url: str | None = None,
) -> None:
    if not settings.DATABASE_URL:
        return
    conn = psycopg2.connect(sanitize_pg_dsn(settings.DATABASE_URL), connect_timeout=5)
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


def update_segment_in_postgres_sync(
    meeting_id: str,
    segment_id: str,
    text: str | None = None,
    speaker: str | None = None,
) -> None:
    if not settings.DATABASE_URL or (text is None and speaker is None):
        return
    clauses: list[str] = []
    params: list[Any] = []
    if text is not None:
        clauses.append('"text" = %s')
        params.append(text)
    if speaker is not None:
        clauses.append('"speaker" = %s')
        params.append(speaker)
    params.extend([meeting_id, segment_id])

    conn = psycopg2.connect(sanitize_pg_dsn(settings.DATABASE_URL), connect_timeout=5)
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    f'UPDATE "TranscriptSegment" SET {", ".join(clauses)} WHERE "meetingId" = %s AND "id" = %s',
                    tuple(params),
                )
    finally:
        conn.close()


def rename_speaker_in_postgres_sync(
    meeting_id: str,
    old_speaker: str,
    new_speaker: str,
) -> None:
    if not settings.DATABASE_URL:
        return
    conn = psycopg2.connect(sanitize_pg_dsn(settings.DATABASE_URL), connect_timeout=5)
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    'UPDATE "TranscriptSegment" SET "speaker" = %s WHERE "meetingId" = %s AND "speaker" = %s',
                    (new_speaker, meeting_id, old_speaker),
                )
    finally:
        conn.close()


async def save_and_publish_segments(
    meeting_id: str,
    segments: list[dict[str, Any]],
    stream_delay_s: float = 0.0,
    recording_key: str | None = None,
    recording_url: str | None = None,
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

    last_exc: Exception | None = None
    for attempt in range(3):
        nc = None
        try:
            nc = await nats.connect(settings.NATS_URL)
            for seg in segments:
                await nc.publish("transcript.chunk", json.dumps(seg).encode())
                if stream_delay_s > 0:
                    await asyncio.sleep(stream_delay_s)
            complete_payload: dict[str, Any] = {"meetingId": meeting_id, "segments": segments}
            if recording_url:
                complete_payload["recordingUrl"] = recording_url
            if recording_key:
                complete_payload["recordingKey"] = recording_key
            await nc.publish("transcript.complete", json.dumps(complete_payload).encode())
            await nc.flush()
            last_exc = None
            break
        except Exception as exc:
            last_exc = exc
            if attempt < 2:
                await asyncio.sleep(0.2 * (2 ** attempt))
        finally:
            if nc is not None:
                try:
                    await nc.close()
                except Exception:
                    pass
    if last_exc is not None:
        capture_backend_error("nats_publish", last_exc, meetingId=meeting_id)
