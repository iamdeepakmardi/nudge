import asyncio
import base64
import hashlib
import hmac
import json
import logging
import time
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
import uuid
from typing import Any, Dict, List, Optional, Tuple
import boto3
from botocore.exceptions import ClientError
from fastapi import FastAPI, File, HTTPException, Query, Request, Response, UploadFile, WebSocket, WebSocketDisconnect
import httpx
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest
from pydantic import BaseModel
from pydantic_settings import BaseSettings, SettingsConfigDict
from deepgram import DeepgramClient
from motor.motor_asyncio import AsyncIOMotorClient
import nats
import psycopg2
import sentry_sdk
import websockets

logger = logging.getLogger("transcription-service")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env.local", extra="ignore")
    PORT: int = 5001
    JWT_SECRET: str = ""
    DEEPGRAM_API_KEY: str = ""
    GROQ_API_KEY: str = ""
    GROQ_WHISPER_MODEL: str = "whisper-large-v3-turbo"
    GROQ_WHISPER_LANGUAGE: str = "en"
    NATS_URL: str = "nats://localhost:4222"
    MONGO_URL: str = "mongodb://localhost:27017"
    MONGO_DB: str = "nudge"
    DATABASE_URL: str = ""
    AWS_ENDPOINT_URL: str = "http://localhost:4566"
    AWS_ACCESS_KEY_ID: str = "test"
    AWS_SECRET_ACCESS_KEY: str = "test"
    AWS_DEFAULT_REGION: str = "us-east-1"
    S3_RECORDINGS_BUCKET: str = "nudge-recordings"
    SENTRY_DSN: str = ""
    SENTRY_ENVIRONMENT: str = "development"


settings = Settings()
if settings.SENTRY_DSN:
    sentry_sdk.init(
        dsn=settings.SENTRY_DSN,
        environment=settings.SENTRY_ENVIRONMENT,
        traces_sample_rate=0.1,
    )
    sentry_sdk.set_tag("service", "transcription-service")

HTTP_REQUEST_DURATION = Histogram(
    "http_request_duration_seconds",
    "Duration of HTTP requests in seconds",
    ["service", "method", "path", "status"],
)
PERSISTENCE_ERRORS_TOTAL = Counter(
    "nudge_errors_total",
    "Total captured errors by service and type",
    ["service", "type"],
)

app = FastAPI(title="Nudge Transcription Service")


@app.middleware("http")
async def prometheus_middleware(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    elapsed = time.perf_counter() - start
    HTTP_REQUEST_DURATION.labels(
        service="transcription-service",
        method=request.method,
        path=request.url.path,
        status=str(response.status_code),
    ).observe(elapsed)
    return response


def capture_backend_error(err_type: str, exc: Exception, **context: Any) -> None:
    PERSISTENCE_ERRORS_TOTAL.labels(service="transcription-service", type=err_type).inc()
    logger.warning("transcription-service error [%s] %s: %s", err_type, context, exc)
    if settings.SENTRY_DSN:
        with sentry_sdk.push_scope() as scope:
            for key, value in context.items():
                scope.set_extra(key, value)
            sentry_sdk.capture_exception(exc)

has_real_deepgram = bool(settings.DEEPGRAM_API_KEY and settings.DEEPGRAM_API_KEY != "dev-placeholder")
has_real_groq = bool(settings.GROQ_API_KEY)
dg_client = DeepgramClient(api_key=settings.DEEPGRAM_API_KEY) if has_real_deepgram else None
mongo_client = AsyncIOMotorClient(settings.MONGO_URL)
db = mongo_client[settings.MONGO_DB]


class S3AudioStorage:
    """Uploads meeting audio blobs to S3 / LocalStack."""

    def __init__(self) -> None:
        self._bucket_ready = False
        self._client = boto3.client(
            "s3",
            endpoint_url=settings.AWS_ENDPOINT_URL or None,
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            region_name=settings.AWS_DEFAULT_REGION,
        )

    def _ensure_bucket(self) -> None:
        if self._bucket_ready:
            return
        try:
            self._client.head_bucket(Bucket=settings.S3_RECORDINGS_BUCKET)
            self._bucket_ready = True
        except ClientError:
            self._client.create_bucket(Bucket=settings.S3_RECORDINGS_BUCKET)
            self._bucket_ready = True

    def upload_audio_sync(
        self, meeting_id: str, audio_bytes: bytes, content_type: str = "audio/webm", ext: str = "webm"
    ) -> Optional[Tuple[str, str]]:
        if not audio_bytes:
            return None
        try:
            self._ensure_bucket()
            key = f"meetings/{meeting_id}/recording-{int(time.time() * 1000)}.{ext}"
            self._client.put_object(
                Bucket=settings.S3_RECORDINGS_BUCKET,
                Key=key,
                Body=audio_bytes,
                ContentType=content_type,
            )
            return key, f"/api/meetings/{meeting_id}/recording"
        except Exception:
            return None


s3_storage = S3AudioStorage()


class SeedSegmentsRequest(BaseModel):
    segments: List[dict[str, Any]]


class UpdateSegmentRequest(BaseModel):
    text: Optional[str] = None
    speaker: Optional[str] = None


class RenameSpeakerRequest(BaseModel):
    oldSpeaker: str
    newSpeaker: str


class TranscribeUrlRequest(BaseModel):
    meetingId: str
    recordingUrl: str
    speakerTimelineUrl: Optional[str] = None
    participantsUrl: Optional[str] = None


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
                    cur.execute('DELETE FROM "TranscriptSegment" WHERE "meetingId" = %s', (meeting_id,))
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


@app.get("/health")
async def health():
    mongo_status = "ok"
    try:
        await mongo_client.admin.command("ping")
    except Exception as exc:
        mongo_status = "degraded"
        capture_backend_error("mongo_health", exc)
    return {
        "status": "ok",
        "service": "transcription-service",
        "deepgramConfigured": has_real_deepgram,
        "groqConfigured": has_real_groq,
        "mongo": mongo_status,
    }


@app.get("/metrics")
async def metrics():
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)


@app.get("/transcripts/{meeting_id}")
async def get_transcripts(meeting_id: str):
    try:
        cursor = db.transcripts.find({"meetingId": meeting_id}, {"_id": 0}).sort("startTimeMs", 1)
        segments = await cursor.to_list(length=1000)
        return {"meetingId": meeting_id, "segments": segments}
    except Exception as exc:
        capture_backend_error("mongo_read", exc, meetingId=meeting_id)
        return {"meetingId": meeting_id, "segments": [], "error": "mongo_unavailable"}


@app.post("/transcripts/{meeting_id}")
async def save_transcripts(meeting_id: str, req: SeedSegmentsRequest):
    segments = [{**seg, "meetingId": meeting_id} for seg in req.segments]
    try:
        if segments:
            await db.transcripts.delete_many({"meetingId": meeting_id})
            await db.transcripts.insert_many([dict(seg) for seg in segments])
    except Exception as exc:
        capture_backend_error("mongo_save", exc, meetingId=meeting_id)
    try:
        await asyncio.to_thread(sync_segments_to_postgres_sync, meeting_id, segments)
    except Exception as exc:
        capture_backend_error("postgres_sync", exc, meetingId=meeting_id)
    return {"meetingId": meeting_id, "segmentsCount": len(segments)}


@app.patch("/transcripts/{meeting_id}/segments/{segment_id}")
async def update_segment(meeting_id: str, segment_id: str, req: UpdateSegmentRequest):
    updates: Dict[str, Any] = {}
    if req.text is not None:
        updates["text"] = req.text
    if req.speaker is not None:
        updates["speaker"] = req.speaker
    if updates:
        try:
            await db.transcripts.update_one(
                {"meetingId": meeting_id, "id": segment_id},
                {"$set": updates},
            )
        except Exception as exc:
            capture_backend_error("mongo_update", exc, meetingId=meeting_id, segmentId=segment_id)
    return {"updated": True, "segmentId": segment_id}


@app.post("/transcripts/{meeting_id}/speakers/rename")
async def rename_speaker(meeting_id: str, req: RenameSpeakerRequest):
    try:
        await db.transcripts.update_many(
            {"meetingId": meeting_id, "speaker": req.oldSpeaker},
            {"$set": {"speaker": req.newSpeaker}},
        )
    except Exception as exc:
        capture_backend_error("mongo_rename", exc, meetingId=meeting_id)
    return {"updated": True, "oldSpeaker": req.oldSpeaker, "newSpeaker": req.newSpeaker}


def _extract_segments_from_deepgram(meeting_id: str, response: Any) -> List[Dict[str, Any]]:
    results = getattr(response, "results", None)
    utterances = (getattr(results, "utterances", None) if results else None) or []
    if utterances:
        return [
            {
                "id": str(uuid.uuid4()),
                "meetingId": meeting_id,
                "speaker": f"Speaker {getattr(u, 'speaker', 0) or 0}",
                "text": u.transcript,
                "startTimeMs": int(u.start * 1000),
                "endTimeMs": int(u.end * 1000),
                "confidence": float(getattr(u, "confidence", 0.95) or 0.95),
                "isFinal": True,
            }
            for u in utterances
            if getattr(u, "transcript", "").strip()
        ]

    channels = (getattr(results, "channels", None) if results else None) or []
    if channels:
        alts = getattr(channels[0], "alternatives", None) or []
        if alts:
            alt = alts[0]
            transcript_text = (getattr(alt, "transcript", None) or "").strip()
            if transcript_text:
                words = getattr(alt, "words", None) or []
                start_ms = int(float(getattr(words[0], "start", 0) or 0) * 1000) if words else 0
                end_ms = int(float(getattr(words[-1], "end", 1) or 1) * 1000) if words else 1000
                return [
                    {
                        "id": str(uuid.uuid4()),
                        "meetingId": meeting_id,
                        "speaker": f"Speaker {getattr(words[0], 'speaker', 0) or 0}" if words else "Speaker 0",
                        "text": transcript_text,
                        "startTimeMs": start_ms,
                        "endTimeMs": max(start_ms + 100, end_ms),
                        "confidence": float(getattr(alt, "confidence", 0.95) or 0.95),
                        "isFinal": True,
                    }
                ]
    return []


def _infer_media_ext(url: str, content_type: str) -> str:
    clean_ct = content_type.split(";", 1)[0].strip().lower()
    ct_map = {
        "video/mp4": "mp4",
        "audio/mp4": "mp4",
        "audio/webm": "webm",
        "video/webm": "webm",
        "audio/mpeg": "mp3",
        "audio/wav": "wav",
        "audio/x-wav": "wav",
        "audio/ogg": "ogg",
    }
    if clean_ct in ct_map:
        return ct_map[clean_ct]
    path_part = url.split("?", 1)[0].rsplit("/", 1)[-1]
    if "." in path_part:
        return path_part.rsplit(".", 1)[-1].lower()
    return "mp4"


def _extract_segments_from_groq(meeting_id: str, data: Dict[str, Any]) -> List[Dict[str, Any]]:
    raw_segments = data.get("segments") or []
    segments: List[Dict[str, Any]] = []
    for seg in raw_segments:
        text = (seg.get("text") or "").strip()
        if not text:
            continue
        start_ms = int(float(seg.get("start", 0)) * 1000)
        end_ms = int(float(seg.get("end", max(0.5, float(seg.get("start", 0)) + 0.5))) * 1000)
        avg_logprob = seg.get("avg_logprob")
        confidence = (
            round(min(0.99, max(0.5, 1.0 + float(avg_logprob))), 3)
            if isinstance(avg_logprob, (int, float))
            else 0.95
        )
        segments.append(
            {
                "id": str(uuid.uuid4()),
                "meetingId": meeting_id,
                "speaker": "Speaker 0",
                "text": text,
                "startTimeMs": start_ms,
                "endTimeMs": max(start_ms + 100, end_ms),
                "confidence": confidence,
                "isFinal": True,
            }
        )
    if segments:
        return segments

    full_text = (data.get("text") or "").strip()
    if full_text:
        duration_ms = int(float(data.get("duration") or 1.0) * 1000)
        return [
            {
                "id": str(uuid.uuid4()),
                "meetingId": meeting_id,
                "speaker": "Speaker 0",
                "text": full_text,
                "startTimeMs": 0,
                "endTimeMs": max(500, duration_ms),
                "confidence": 0.95,
                "isFinal": True,
            }
        ]
    return []


async def _transcribe_with_groq(
    meeting_id: str,
    audio_bytes: bytes,
    content_type: str,
    ext: str,
) -> List[Dict[str, Any]]:
    form_data: Dict[str, str] = {
        "model": settings.GROQ_WHISPER_MODEL,
        "response_format": "verbose_json",
    }
    if settings.GROQ_WHISPER_LANGUAGE:
        form_data["language"] = settings.GROQ_WHISPER_LANGUAGE

    async with httpx.AsyncClient(timeout=120.0) as client:
        resp = await client.post(
            "https://api.groq.com/openai/v1/audio/transcriptions",
            headers={"Authorization": f"Bearer {settings.GROQ_API_KEY}"},
            data=form_data,
            files={"file": (f"recording.{ext}", audio_bytes, content_type)},
        )
        if resp.status_code >= 400:
            raise HTTPException(
                status_code=502,
                detail=f"Groq Whisper transcription failed ({resp.status_code}): {resp.text}",
            )
        return _extract_segments_from_groq(meeting_id, resp.json())


def _apply_recall_speaker_names(
    segments: List[Dict[str, Any]],
    speaker_timeline: List[Dict[str, Any]],
    participants: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    if not segments:
        return segments

    named_participants = [
        p.get("name").strip()
        for p in participants
        if isinstance(p.get("name"), str) and p.get("name").strip()
    ]
    sole_participant = named_participants[0] if len(set(named_participants)) == 1 else None

    intervals: List[Tuple[int, int, str]] = []
    for entry in speaker_timeline:
        participant = entry.get("participant") or {}
        name = participant.get("name")
        if not isinstance(name, str) or not name.strip():
            continue
        start_rel = (entry.get("start_timestamp") or {}).get("relative")
        end_rel = (entry.get("end_timestamp") or {}).get("relative")
        if isinstance(start_rel, (int, float)) and isinstance(end_rel, (int, float)):
            intervals.append((int(start_rel * 1000), int(end_rel * 1000), name.strip()))

    if not intervals and not sole_participant:
        return segments

    for seg in segments:
        seg_start = int(seg.get("startTimeMs", 0))
        seg_end = int(seg.get("endTimeMs", seg_start))
        overlap_by_name: Dict[str, int] = {}
        for iv_start, iv_end, name in intervals:
            overlap = min(seg_end, iv_end) - max(seg_start, iv_start)
            if overlap > 0:
                overlap_by_name[name] = overlap_by_name.get(name, 0) + overlap
        if overlap_by_name:
            seg["speaker"] = max(overlap_by_name.items(), key=lambda kv: kv[1])[0]
        elif sole_participant:
            seg["speaker"] = sole_participant

    return segments


async def _transcribe_audio_bytes(
    meeting_id: str,
    audio_bytes: bytes,
    content_type: str,
    ext: str,
    speaker_timeline: Optional[List[Dict[str, Any]]] = None,
    participants: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    if not dg_client and not has_real_groq:
        raise HTTPException(
            status_code=503,
            detail="Neither DEEPGRAM_API_KEY nor GROQ_API_KEY is configured for transcription.",
        )
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Audio payload is empty.")

    uploaded = await asyncio.to_thread(
        s3_storage.upload_audio_sync, meeting_id, audio_bytes, content_type, ext
    )
    recording_key, recording_url = uploaded if uploaded else (None, None)

    segments: List[Dict[str, Any]] = []
    if dg_client:
        try:
            response = await asyncio.to_thread(
                dg_client.listen.v1.media.transcribe_file,
                request=audio_bytes,
                model="nova-2",
                smart_format=True,
                diarize=True,
                utterances=True,
            )
            segments = _extract_segments_from_deepgram(meeting_id, response)
        except Exception as exc:
            if not has_real_groq:
                raise
            logger.warning("Deepgram failed (%s); falling back to Groq Whisper", exc)
            segments = await _transcribe_with_groq(meeting_id, audio_bytes, content_type, ext)
    else:
        segments = await _transcribe_with_groq(meeting_id, audio_bytes, content_type, ext)

    segments = _apply_recall_speaker_names(segments, speaker_timeline or [], participants or [])

    await save_and_publish_segments(
        meeting_id,
        segments,
        recording_key=recording_key,
        recording_url=recording_url,
    )
    return {
        "meetingId": meeting_id,
        "segmentsCount": len(segments),
        "segments": segments,
        "recordingUrl": recording_url,
    }


@app.post("/transcribe/file")
async def transcribe_file(
    meeting_id: str = Query(...),
    file: UploadFile = File(...),
):
    if not dg_client and not has_real_groq:
        raise HTTPException(
            status_code=503,
            detail="Neither DEEPGRAM_API_KEY nor GROQ_API_KEY is configured for transcription.",
        )

    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Uploaded audio file is empty.")

    content_type = file.content_type or "audio/webm"
    ext = (file.filename or "recording.webm").rsplit(".", 1)[-1] if "." in (file.filename or "") else "webm"
    return await _transcribe_audio_bytes(meeting_id, audio_bytes, content_type, ext)


@app.post("/transcribe/url")
async def transcribe_url(req: TranscribeUrlRequest):
    if not dg_client and not has_real_groq:
        raise HTTPException(
            status_code=503,
            detail="Neither DEEPGRAM_API_KEY nor GROQ_API_KEY is configured for transcription.",
        )

    speaker_timeline: List[Dict[str, Any]] = []
    participants: List[Dict[str, Any]] = []
    async with httpx.AsyncClient(timeout=120.0, follow_redirects=True) as client:
        resp = await client.get(req.recordingUrl)
        if resp.status_code >= 400:
            raise HTTPException(
                status_code=502,
                detail=f"Failed to download recording ({resp.status_code})",
            )
        audio_bytes = resp.content
        content_type = resp.headers.get("content-type", "video/mp4").split(";", 1)[0].strip()

        if req.speakerTimelineUrl:
            try:
                tl_resp = await client.get(req.speakerTimelineUrl)
                if tl_resp.status_code < 400:
                    data = tl_resp.json()
                    if isinstance(data, list):
                        speaker_timeline = data
            except Exception as exc:
                logger.warning("Failed fetching Recall speaker_timeline: %s", exc)

        if req.participantsUrl:
            try:
                p_resp = await client.get(req.participantsUrl)
                if p_resp.status_code < 400:
                    data = p_resp.json()
                    if isinstance(data, list):
                        participants = data
            except Exception as exc:
                logger.warning("Failed fetching Recall participants: %s", exc)

    ext = _infer_media_ext(req.recordingUrl, content_type)
    return await _transcribe_audio_bytes(
        req.meetingId,
        audio_bytes,
        content_type,
        ext,
        speaker_timeline=speaker_timeline,
        participants=participants,
    )


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def verify_jwt_token(token: str) -> Optional[str]:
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
        signing_input = f"{header_b64}.{payload_b64}".encode("utf-8")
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


@app.websocket("/ws/transcribe/{meeting_id}")
async def ws_transcribe_live(websocket: WebSocket, meeting_id: str):
    """
    Real-time browser audio streaming endpoint.
    Accepts binary audio chunks from MediaRecorder, proxies to Deepgram live WebSocket
    (or simulated fallback), emits transcript.chunk events to NATS, and on close
    uploads the recorded audio to S3 and persists final segments.
    """
    token = websocket.query_params.get("token")
    if not token:
        auth_header = websocket.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()

    if not token:
        await websocket.close(code=1008, reason="Missing token")
        return

    user_id = verify_jwt_token(token)
    if not user_id:
        await websocket.close(code=1008, reason="Invalid or expired token")
        return

    has_access = await asyncio.to_thread(verify_meeting_access_sync, user_id, meeting_id)
    if not has_access:
        await websocket.close(code=1008, reason="Forbidden or meeting not found")
        return

    if not has_real_deepgram and not has_real_groq:
        await websocket.close(code=1011, reason="No transcription provider configured")
        return

    await websocket.accept()
    audio_buffer = bytearray()
    final_segments: List[Dict[str, Any]] = []

    nc = None
    try:
        nc = await nats.connect(settings.NATS_URL)
    except Exception:
        nc = None

    dg_url = (
        "wss://api.deepgram.com/v1/listen"
        "?model=nova-2&smart_format=true&diarize=true&interim_results=true"
    )
    used_deepgram_ws = False
    if has_real_deepgram:
        try:
            async with websockets.connect(
                dg_url,
                additional_headers={"Authorization": f"Token {settings.DEEPGRAM_API_KEY}"},
            ) as dg_ws:
                used_deepgram_ws = True

                async def forward_from_deepgram():
                    async for raw in dg_ws:
                        data = json.loads(raw)
                        channel = data.get("channel", {})
                        alts = channel.get("alternatives", [])
                        if not alts:
                            continue
                        alt = alts[0]
                        transcript_text = (alt.get("transcript") or "").strip()
                        if not transcript_text:
                            continue
                        is_final = bool(data.get("is_final", False))
                        words = alt.get("words") or []
                        speaker_idx = words[0].get("speaker", 0) if words else 0
                        start_ms = int(float(data.get("start", 0)) * 1000)
                        duration_ms = int(float(data.get("duration", 0.5)) * 1000)
                        seg = {
                            "id": str(uuid.uuid4()),
                            "meetingId": meeting_id,
                            "speaker": f"Speaker {speaker_idx}",
                            "text": transcript_text,
                            "startTimeMs": start_ms,
                            "endTimeMs": start_ms + max(100, duration_ms),
                            "confidence": float(alt.get("confidence", 0.92)),
                            "isFinal": is_final,
                        }
                        if is_final:
                            final_segments.append(seg)
                        if nc:
                            await nc.publish("transcript.chunk", json.dumps(seg).encode())
                        await websocket.send_json({"type": "transcript.chunk", "payload": seg})

                reader_task = asyncio.create_task(forward_from_deepgram())
                try:
                    while True:
                        msg = await websocket.receive()
                        if msg.get("type") == "websocket.disconnect":
                            break
                        if "bytes" in msg and msg["bytes"]:
                            chunk = msg["bytes"]
                            audio_buffer.extend(chunk)
                            await dg_ws.send(chunk)
                        elif "text" in msg and msg["text"] == "STOP":
                            await dg_ws.send(json.dumps({"type": "CloseStream"}))
                            break
                except WebSocketDisconnect:
                    pass
                finally:
                    reader_task.cancel()
        except Exception as exc:
            capture_backend_error("deepgram_ws", exc, meetingId=meeting_id)

    if not used_deepgram_ws and has_real_groq:
        try:
            while True:
                msg = await websocket.receive()
                if msg.get("type") == "websocket.disconnect":
                    break
                if "bytes" in msg and msg["bytes"]:
                    audio_buffer.extend(msg["bytes"])
                elif "text" in msg and msg["text"] == "STOP":
                    break
        except WebSocketDisconnect:
            pass

        if audio_buffer:
            try:
                final_segments = await _transcribe_with_groq(
                    meeting_id, bytes(audio_buffer), "audio/webm", "webm"
                )
                for seg in final_segments:
                    if nc:
                        await nc.publish("transcript.chunk", json.dumps(seg).encode())
                    try:
                        await websocket.send_json({"type": "transcript.chunk", "payload": seg})
                    except Exception:
                        pass
            except Exception as exc:
                capture_backend_error("groq_ws_fallback", exc, meetingId=meeting_id)

    uploaded = await asyncio.to_thread(
        s3_storage.upload_audio_sync, meeting_id, bytes(audio_buffer), "audio/webm", "webm"
    )
    recording_key, recording_url = uploaded if uploaded else (None, None)

    if nc:
        try:
            await nc.close()
        except Exception:
            pass

    if final_segments or recording_url:
        await save_and_publish_segments(
            meeting_id,
            final_segments,
            recording_key=recording_key,
            recording_url=recording_url,
        )
