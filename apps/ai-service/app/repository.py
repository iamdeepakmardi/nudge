from __future__ import annotations

import json
import logging
import uuid
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import psycopg2  # type: ignore[import-untyped]
from app.config import settings
from app.embeddings import format_pgvector
from app.schemas import MeetingAnalysis

logger = logging.getLogger(__name__)


def sanitize_pg_dsn(dsn: str) -> str:
    """Strips Prisma-specific query parameters (e.g. pgbouncer) unsupported by libpq/psycopg2."""
    parts = urlsplit(dsn)
    if not parts.query:
        return dsn
    blocked = {"pgbouncer", "connection_limit", "pool_timeout", "schema"}
    kept = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k not in blocked]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(kept), parts.fragment))


def fetch_meeting_context(meeting_id: str) -> dict[str, Any]:
    if not settings.DATABASE_URL:
        return {}

    conn = psycopg2.connect(sanitize_pg_dsn(settings.DATABASE_URL), connect_timeout=5)
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT m."title", m."workspaceId", u."email"
                FROM "Meeting" m
                JOIN "Workspace" w ON w."id" = m."workspaceId"
                JOIN "User" u ON u."id" = w."ownerId"
                WHERE m."id" = %s
                """,
                (meeting_id,),
            )
            row = cur.fetchone()
            if not row:
                return {}

            title, workspace_id, recipient_email = row
            cur.execute(
                """
                SELECT "provider", "enabled", "webhookUrl"
                FROM "Integration"
                WHERE "workspaceId" = %s
                """,
                (workspace_id,),
            )
            integrations = cur.fetchall()
            slack_webhook_url = None
            for provider, enabled, webhook_url in integrations:
                if (
                    provider == "slack"
                    and enabled
                    and isinstance(webhook_url, str)
                    and webhook_url.startswith("https://")
                ):
                    slack_webhook_url = webhook_url

            context: dict[str, Any] = {
                "title": title,
                "workspaceId": workspace_id,
                "recipientEmail": recipient_email,
            }
            if slack_webhook_url:
                context["slackWebhookUrl"] = slack_webhook_url
            return context
    finally:
        conn.close()


def persist_to_postgres(
    meeting_id: str,
    analysis: MeetingAnalysis,
    participants: list[dict[str, Any]],
    topic_matches: list[dict[str, Any]] | None = None,
) -> None:
    if not settings.DATABASE_URL:
        return
    summary_text = "\n".join(f"• {s}" for s in analysis.summary)
    chapters_json = json.dumps([c.model_dump() for c in analysis.chapters])
    topic_matches_json = json.dumps(topic_matches or [])

    conn = psycopg2.connect(sanitize_pg_dsn(settings.DATABASE_URL), connect_timeout=5)
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE "Meeting"
                    SET "aiSummary" = %s,
                        "decisions" = %s,
                        "sentimentScore" = %s,
                        "sentimentLabel" = %s,
                        "chapters" = %s::jsonb,
                        "topicMatches" = %s::jsonb,
                        "status" = 'completed',
                        "endedAt" = COALESCE("endedAt", NOW())
                    WHERE "id" = %s
                    """,
                    (
                        summary_text,
                        analysis.decisions,
                        float(analysis.sentiment_score),
                        analysis.sentiment_label,
                        chapters_json,
                        topic_matches_json,
                        meeting_id,
                    ),
                )
                cur.execute('DELETE FROM "Participant" WHERE "meetingId" = %s', (meeting_id,))
                for p in participants:
                    cur.execute(
                        'INSERT INTO "Participant" ("id", "meetingId", "name", "talkPct") VALUES (%s, %s, %s, %s)',
                        (str(uuid.uuid4()), meeting_id, p["name"], int(p["talkPct"])),
                    )
                cur.execute('DELETE FROM "ActionItem" WHERE "meetingId" = %s', (meeting_id,))
                for item in analysis.action_items:
                    cur.execute(
                        """
                        INSERT INTO "ActionItem" ("id", "meetingId", "ownerName", "task", "deadline", "done", "createdAt")
                        VALUES (%s, %s, %s, %s, %s, false, NOW())
                        """,
                        (str(uuid.uuid4()), meeting_id, item.owner, item.task, item.deadline),
                    )
    finally:
        conn.close()


def mark_meeting_failed(meeting_id: str) -> None:
    if not settings.DATABASE_URL:
        return
    conn = psycopg2.connect(sanitize_pg_dsn(settings.DATABASE_URL), connect_timeout=5)
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE "Meeting"
                    SET "status" = 'failed'
                    WHERE "id" = %s
                    """,
                    (meeting_id,),
                )
    finally:
        conn.close()


def _chunk_attr(chunk: Any, key: str, default: Any = None) -> Any:
    if isinstance(chunk, dict):
        return chunk.get(key, default)
    return getattr(chunk, key, default)


def upsert_meeting_embeddings(
    meeting_id: str,
    chunks: list[Any],
    embeddings: list[list[float]],
    model: str | None = None,
) -> int:
    """Parameterized upsert of meeting chunk embeddings into Postgres pgvector."""
    if not settings.DATABASE_URL or not meeting_id or (not chunks and not embeddings):
        return 0
    if len(chunks) != len(embeddings):
        raise ValueError(
            f"chunks count ({len(chunks)}) must match embeddings count ({len(embeddings)})"
        )

    embedding_model = model or getattr(settings, "EMBEDDING_MODEL", "text-embedding-3-small")
    conn = psycopg2.connect(sanitize_pg_dsn(settings.DATABASE_URL), connect_timeout=5)
    try:
        with conn:
            with conn.cursor() as cur:
                for i, (chunk, vec) in enumerate(zip(chunks, embeddings)):
                    chunk_index = int(_chunk_attr(chunk, "chunk_index", i))
                    content = str(_chunk_attr(chunk, "content", ""))
                    speaker = _chunk_attr(chunk, "speaker", None)
                    start_time_ms = int(_chunk_attr(chunk, "start_time_ms", 0) or 0)
                    end_time_ms = int(_chunk_attr(chunk, "end_time_ms", start_time_ms) or 0)
                    metadata = _chunk_attr(chunk, "metadata", None)
                    source_segment_ids = _chunk_attr(chunk, "source_segment_ids", None)
                    meta_dict: dict[str, Any] = dict(metadata) if isinstance(metadata, dict) else {}
                    if source_segment_ids is not None and "source_segment_ids" not in meta_dict:
                        meta_dict["source_segment_ids"] = list(source_segment_ids)
                    metadata_json = json.dumps(meta_dict)
                    vec_literal = format_pgvector(vec)

                    cur.execute(
                        """
                        INSERT INTO "MeetingEmbedding" (
                            "id", "meetingId", "chunkIndex", "content", "speaker",
                            "startTimeMs", "endTimeMs", "metadata", "embedding", "model", "createdAt"
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::vector, %s, NOW())
                        ON CONFLICT ("meetingId", "chunkIndex") DO UPDATE SET
                            "content" = EXCLUDED."content",
                            "speaker" = EXCLUDED."speaker",
                            "startTimeMs" = EXCLUDED."startTimeMs",
                            "endTimeMs" = EXCLUDED."endTimeMs",
                            "metadata" = EXCLUDED."metadata",
                            "embedding" = EXCLUDED."embedding",
                            "model" = EXCLUDED."model"
                        """,
                        (
                            str(uuid.uuid4()),
                            meeting_id,
                            chunk_index,
                            content,
                            speaker,
                            start_time_ms,
                            end_time_ms,
                            metadata_json,
                            vec_literal,
                            embedding_model,
                        ),
                    )
        return len(chunks)
    finally:
        conn.close()


def search_meeting_embeddings_pgvector(
    meeting_id: str,
    query_embedding: list[float],
    top_k: int = 10,
    min_score: float = 0.0,
) -> list[dict[str, Any]]:
    """Cosine similarity search over MeetingEmbedding via pgvector. Returns [] on unavailable DB/pgvector."""
    if not settings.DATABASE_URL or not meeting_id or not query_embedding or top_k <= 0:
        return []

    try:
        vec_literal = format_pgvector(query_embedding)
    except ValueError as exc:
        logger.warning("Invalid query embedding for pgvector search: %s", exc)
        return []

    conn = None
    try:
        conn = psycopg2.connect(sanitize_pg_dsn(settings.DATABASE_URL), connect_timeout=5)
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT "id", "meetingId", "chunkIndex", "content", "speaker",
                       "startTimeMs", "endTimeMs", "metadata", "model",
                       (1 - ("embedding" <=> %s::vector)) AS score
                FROM "MeetingEmbedding"
                WHERE "meetingId" = %s
                  AND (1 - ("embedding" <=> %s::vector)) >= %s
                ORDER BY "embedding" <=> %s::vector ASC
                LIMIT %s
                """,
                (vec_literal, meeting_id, vec_literal, min_score, vec_literal, top_k),
            )
            rows = cur.fetchall()
        results: list[dict[str, Any]] = []
        for row in rows:
            raw_meta = row[7]
            if isinstance(raw_meta, str):
                try:
                    raw_meta = json.loads(raw_meta)
                except ValueError:
                    raw_meta = {}
            results.append(
                {
                    "id": row[0],
                    "meetingId": row[1],
                    "chunkIndex": row[2],
                    "content": row[3],
                    "speaker": row[4],
                    "startTimeMs": row[5],
                    "endTimeMs": row[6],
                    "metadata": raw_meta if isinstance(raw_meta, dict) else {},
                    "model": row[8],
                    "score": float(row[9]) if row[9] is not None else 0.0,
                }
            )
        return results
    except Exception as exc:
        logger.warning("pgvector search failed for meeting %s: %s", meeting_id, exc)
        return []
    finally:
        if conn is not None:
            conn.close()
