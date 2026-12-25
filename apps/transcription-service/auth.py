from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

import psycopg2  # type: ignore[import-untyped]
from config import capture_backend_error, settings
from db_sync import sanitize_pg_dsn


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def verify_jwt_token(token: str) -> str | None:
    if not settings.JWT_SECRET or not token:
        return None
    parts = token.split(".")
    if len(parts) != 3:
        return None
    header_b64, payload_b64, sig_b64 = parts
    try:
        header = json.loads(_b64url_decode(header_b64))
        if header.get("alg") != "HS256":
            return None
        signing_input = f"{header_b64}.{payload_b64}".encode()
        expected_sig = base64.urlsafe_b64encode(
            hmac.new(settings.JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
        ).rstrip(b"=").decode("ascii")
        if not hmac.compare_digest(expected_sig, sig_b64):
            return None
        payload = json.loads(_b64url_decode(payload_b64))
    except Exception:
        return None

    exp = payload.get("exp")
    if exp is not None:
        try:
            if float(exp) <= time.time():
                return None
        except (TypeError, ValueError):
            return None

    sub = payload.get("sub")
    return sub if isinstance(sub, str) and sub else None


def verify_meeting_access_sync(user_id: str, meeting_id: str) -> bool:
    if not settings.DATABASE_URL:
        return False
    conn = psycopg2.connect(sanitize_pg_dsn(settings.DATABASE_URL))
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT w."ownerId", wm."role"::text
                FROM "Meeting" m
                JOIN "Workspace" w ON w."id" = m."workspaceId"
                LEFT JOIN "WorkspaceMember" wm ON wm."workspaceId" = w."id" AND wm."userId" = %s
                WHERE m."id" = %s AND (w."ownerId" = %s OR wm."userId" = %s)
                LIMIT 1
                """,
                (user_id, meeting_id, user_id, user_id),
            )
            row = cur.fetchone()
            if not row:
                return False
            owner_id, role = row
            if owner_id == user_id:
                return True
            return role in ("owner", "admin", "member")
    except Exception as exc:
        capture_backend_error("ws_auth_db", exc, meetingId=meeting_id, userId=user_id)
        return False
    finally:
        conn.close()
