from __future__ import annotations

import json
import uuid
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import psycopg2
from app.config import settings
from app.schemas import MeetingAnalysis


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
