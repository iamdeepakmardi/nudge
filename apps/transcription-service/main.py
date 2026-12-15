from __future__ import annotations

import asyncio
import hmac
import ipaddress
import os
import socket
import time
from typing import Any, Optional
from urllib.parse import urlparse

import httpx
from config import (
    HTTP_REQUEST_DURATION,
    capture_backend_error,
    db,
    dg_client,
    has_real_deepgram,
    has_real_groq,
    logger,
    mongo_client,
)
from db_sync import (
    rename_speaker_in_postgres_sync,
    sync_segments_to_postgres_sync,
    update_segment_in_postgres_sync,
)
from fastapi import (
    Depends,
    FastAPI,
    File,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    WebSocket,
)
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from providers import infer_media_ext as _infer_media_ext
from providers import transcribe_audio_bytes
from pydantic import BaseModel
from ws_live import handle_ws_transcribe_live

app = FastAPI(title="Motivecho Transcription Service")


MAX_AUDIO_BYTES = 200 * 1024 * 1024  # 200 MB


def verify_service_token(x_service_token: Optional[str] = Header(default=None)) -> None:  # noqa: UP045
    secret = os.getenv("INTERNAL_SERVICE_SECRET", "")
    if not secret:
        env_name = os.getenv("NODE_ENV", os.getenv("APP_ENV", "development")).lower()
        if env_name == "production":
            raise HTTPException(status_code=503, detail="Internal service auth misconfigured")
        return
    if not x_service_token or not hmac.compare_digest(x_service_token, secret):
        raise HTTPException(status_code=401, detail="Unauthorized internal request")


def _check_ip_address(ip_str: str) -> None:
    ip = ipaddress.ip_address(ip_str)
    if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_unspecified:
        raise HTTPException(status_code=400, detail="External URL cannot target private IPs")


def validate_external_url(raw_url: str) -> str:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(status_code=400, detail="External URL must use HTTPS")
    host = parsed.hostname.lower().strip("[]")
    if (
        host == "localhost"
        or host.endswith(".localhost")
        or host.endswith(".local")
        or host.endswith(".internal")
    ):
        raise HTTPException(status_code=400, detail="External URL cannot target internal hosts")
    try:
        _check_ip_address(host)
    except ValueError:
        try:
            addr_info = socket.getaddrinfo(host, None)
            for entry in addr_info:
                resolved_ip = str(entry[4][0])
                _check_ip_address(resolved_ip)
        except socket.gaierror:
            pass
    return raw_url.strip()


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


class SegmentInput(BaseModel):
    id: str
    speaker: str
    text: str
    startTimeMs: int = 0
    endTimeMs: int = 0
    confidence: float = 0.95
    isFinal: bool = True


class SeedSegmentsRequest(BaseModel):
    segments: list[SegmentInput]


class UpdateSegmentRequest(BaseModel):
    text: Optional[str] = None  # noqa: UP045
    speaker: Optional[str] = None  # noqa: UP045


class RenameSpeakerRequest(BaseModel):
    oldSpeaker: str
    newSpeaker: str


class TranscribeUrlRequest(BaseModel):
    meetingId: str
    recordingUrl: str
    speakerTimelineUrl: Optional[str] = None  # noqa: UP045
    participantsUrl: Optional[str] = None  # noqa: UP045
    language: Optional[str] = "auto"  # noqa: UP045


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


@app.get("/transcripts/{meeting_id}", dependencies=[Depends(verify_service_token)])
async def get_transcripts(meeting_id: str):
    try:
        cursor = db.transcripts.find({"meetingId": meeting_id}, {"_id": 0}).sort("startTimeMs", 1)
        segments = await cursor.to_list(length=1000)
        return {"meetingId": meeting_id, "segments": segments}
    except Exception as exc:
        capture_backend_error("mongo_read", exc, meetingId=meeting_id)
        return {"meetingId": meeting_id, "segments": [], "error": "mongo_unavailable"}


@app.post("/transcripts/{meeting_id}", dependencies=[Depends(verify_service_token)])
async def save_transcripts(meeting_id: str, req: SeedSegmentsRequest):
    segments = [{**seg.model_dump(), "meetingId": meeting_id} for seg in req.segments]
    try:
        if segments:
            await db.transcripts.delete_many({"meetingId": meeting_id})
            await db.transcripts.insert_many([dict(seg) for seg in segments])
    except Exception as exc:
        capture_backend_error("mongo_save", exc, meetingId=meeting_id)
        raise HTTPException(status_code=503, detail="Failed saving transcript to Mongo") from exc
    try:
        await asyncio.to_thread(sync_segments_to_postgres_sync, meeting_id, segments)
    except Exception as exc:
        capture_backend_error("postgres_sync", exc, meetingId=meeting_id)
        raise HTTPException(status_code=503, detail="Failed syncing transcript to Postgres") from exc
    return {"meetingId": meeting_id, "segmentsCount": len(segments)}


@app.patch("/transcripts/{meeting_id}/segments/{segment_id}", dependencies=[Depends(verify_service_token)])
async def update_segment(meeting_id: str, segment_id: str, req: UpdateSegmentRequest):
    updates: dict[str, Any] = {}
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
        try:
            await asyncio.to_thread(
                update_segment_in_postgres_sync,
                meeting_id,
                segment_id,
                req.text,
                req.speaker,
            )
        except Exception as exc:
            capture_backend_error("postgres_update", exc, meetingId=meeting_id, segmentId=segment_id)
    return {"updated": True, "segmentId": segment_id}


@app.post("/transcripts/{meeting_id}/speakers/rename", dependencies=[Depends(verify_service_token)])
async def rename_speaker(meeting_id: str, req: RenameSpeakerRequest):
    try:
        await db.transcripts.update_many(
            {"meetingId": meeting_id, "speaker": req.oldSpeaker},
            {"$set": {"speaker": req.newSpeaker}},
        )
    except Exception as exc:
        capture_backend_error("mongo_rename", exc, meetingId=meeting_id)
    try:
        await asyncio.to_thread(
            rename_speaker_in_postgres_sync,
            meeting_id,
            req.oldSpeaker,
            req.newSpeaker,
        )
    except Exception as exc:
        capture_backend_error("postgres_rename", exc, meetingId=meeting_id)
    return {"updated": True, "oldSpeaker": req.oldSpeaker, "newSpeaker": req.newSpeaker}


@app.post("/transcribe/file", dependencies=[Depends(verify_service_token)])
async def transcribe_file(
    meeting_id: str = Query(...),
    file: UploadFile = File(...),
):
    if not dg_client and not has_real_groq:
        raise HTTPException(
            status_code=503,
            detail="Neither DEEPGRAM_API_KEY nor GROQ_API_KEY is configured for transcription.",
        )

    audio_bytes = await file.read(MAX_AUDIO_BYTES + 1)
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Uploaded audio file is empty.")
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded audio file exceeds 200MB limit.")

    content_type = file.content_type or "audio/webm"
    ext = (
        (file.filename or "recording.webm").rsplit(".", 1)[-1]
        if "." in (file.filename or "")
        else "webm"
    )
    return await transcribe_audio_bytes(
        meeting_id,
        audio_bytes,
        content_type,
        ext,
        dg_client=dg_client,
        has_real_groq=has_real_groq,
    )


@app.post("/transcribe/url", dependencies=[Depends(verify_service_token)])
async def transcribe_url(req: TranscribeUrlRequest):
    if not dg_client and not has_real_groq:
        raise HTTPException(
            status_code=503,
            detail="Neither DEEPGRAM_API_KEY nor GROQ_API_KEY is configured for transcription.",
        )

    recording_url = validate_external_url(req.recordingUrl)
    speaker_timeline_url = (
        validate_external_url(req.speakerTimelineUrl) if req.speakerTimelineUrl else None
    )
    participants_url = validate_external_url(req.participantsUrl) if req.participantsUrl else None

    speaker_timeline: list[dict[str, Any]] = []
    participants: list[dict[str, Any]] = []
    async with httpx.AsyncClient(timeout=120.0, follow_redirects=False) as client:
        resp = await client.get(recording_url)
        if resp.status_code >= 400:
            raise HTTPException(
                status_code=502,
                detail=f"Failed to download recording ({resp.status_code})",
            )
        if len(resp.content) > MAX_AUDIO_BYTES:
            raise HTTPException(status_code=413, detail="Recording exceeds 200MB limit.")
        audio_bytes = resp.content
        content_type = resp.headers.get("content-type", "video/mp4").split(";", 1)[0].strip()

        if speaker_timeline_url:
            try:
                tl_resp = await client.get(speaker_timeline_url)
                if tl_resp.status_code < 400:
                    data = tl_resp.json()
                    if isinstance(data, list):
                        speaker_timeline = data
            except Exception as exc:
                logger.warning("Failed fetching Recall speaker_timeline: %s", exc)

        if participants_url:
            try:
                p_resp = await client.get(participants_url)
                if p_resp.status_code < 400:
                    data = p_resp.json()
                    if isinstance(data, list):
                        participants = data
            except Exception as exc:
                logger.warning("Failed fetching Recall participants: %s", exc)

    ext = _infer_media_ext(req.recordingUrl, content_type)
    return await transcribe_audio_bytes(
        req.meetingId,
        audio_bytes,
        content_type,
        ext,
        speaker_timeline=speaker_timeline,
        participants=participants,
        language=req.language,
        dg_client=dg_client,
        has_real_groq=has_real_groq,
    )


@app.websocket("/ws/transcribe/{meeting_id}")
async def ws_transcribe_live(websocket: WebSocket, meeting_id: str):
    await handle_ws_transcribe_live(websocket, meeting_id)
