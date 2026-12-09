import asyncio
import time
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, HTTPException, Query, Request, Response, UploadFile, WebSocket
import httpx
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from pydantic import BaseModel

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
from providers import infer_media_ext as _infer_media_ext, transcribe_audio_bytes
from ws_live import handle_ws_transcribe_live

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


@app.post("/transcripts/{meeting_id}/speakers/rename")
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
    return await transcribe_audio_bytes(
        req.meetingId,
        audio_bytes,
        content_type,
        ext,
        speaker_timeline=speaker_timeline,
        participants=participants,
        dg_client=dg_client,
        has_real_groq=has_real_groq,
    )


@app.websocket("/ws/transcribe/{meeting_id}")
async def ws_transcribe_live(websocket: WebSocket, meeting_id: str):
    await handle_ws_transcribe_live(websocket, meeting_id)
