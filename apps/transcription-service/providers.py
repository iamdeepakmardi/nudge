import asyncio
from typing import Any, Dict, List, Optional, Tuple
import uuid

from fastapi import HTTPException
import httpx

from config import dg_client as default_dg_client
from config import has_real_groq as default_has_real_groq
from config import logger, settings
from db_sync import save_and_publish_segments
from storage import s3_storage


def extract_segments_from_deepgram(meeting_id: str, response: Any) -> List[Dict[str, Any]]:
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
                        "speaker": (
                            f"Speaker {getattr(words[0], 'speaker', 0) or 0}"
                            if words
                            else "Speaker 0"
                        ),
                        "text": transcript_text,
                        "startTimeMs": start_ms,
                        "endTimeMs": max(start_ms + 100, end_ms),
                        "confidence": float(getattr(alt, "confidence", 0.95) or 0.95),
                        "isFinal": True,
                    }
                ]
    return []


def infer_media_ext(url: str, content_type: str) -> str:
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


def extract_segments_from_groq(meeting_id: str, data: Dict[str, Any]) -> List[Dict[str, Any]]:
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


async def transcribe_with_groq(
    meeting_id: str,
    audio_bytes: bytes,
    content_type: str,
    ext: str,
    language: Optional[str] = None,
) -> List[Dict[str, Any]]:
    form_data: Dict[str, str] = {
        "model": settings.GROQ_WHISPER_MODEL,
        "response_format": "verbose_json",
    }
    if language and language != "auto":
        form_data["language"] = language
    elif language is None and settings.GROQ_WHISPER_LANGUAGE:
        form_data["language"] = settings.GROQ_WHISPER_LANGUAGE

    last_exc: Optional[Exception] = None
    async with httpx.AsyncClient(timeout=120.0) as client:
        for attempt in range(3):
            try:
                resp = await client.post(
                    "https://api.groq.com/openai/v1/audio/transcriptions",
                    headers={"Authorization": f"Bearer {settings.GROQ_API_KEY}"},
                    data=form_data,
                    files={"file": (f"recording.{ext}", audio_bytes, content_type)},
                )
                if resp.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                    await asyncio.sleep(0.5 * (2 ** attempt))
                    continue
                if resp.status_code >= 400:
                    logger.warning("Groq Whisper error %s: %s", resp.status_code, resp.text[:500])
                    raise HTTPException(
                        status_code=502,
                        detail=f"Groq Whisper transcription failed ({resp.status_code})",
                    )
                return extract_segments_from_groq(meeting_id, resp.json())
            except httpx.HTTPError as exc:
                last_exc = exc
                if attempt < 2:
                    await asyncio.sleep(0.5 * (2 ** attempt))
                    continue
                raise HTTPException(
                    status_code=502,
                    detail=f"Groq Whisper request failed: {exc}",
                ) from exc
    raise HTTPException(
        status_code=502,
        detail=f"Groq Whisper request failed: {last_exc}",
    )


def apply_recall_speaker_names(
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


async def transcribe_audio_bytes(
    meeting_id: str,
    audio_bytes: bytes,
    content_type: str,
    ext: str,
    speaker_timeline: Optional[List[Dict[str, Any]]] = None,
    participants: Optional[List[Dict[str, Any]]] = None,
    language: Optional[str] = None,
    dg_client: Any = default_dg_client,
    has_real_groq: bool = default_has_real_groq,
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
            dg_kwargs: Dict[str, Any] = {
                "request": audio_bytes,
                "model": "nova-2",
                "smart_format": True,
                "diarize": True,
                "utterances": True,
            }
            if language and language != "auto":
                dg_kwargs["language"] = language
            else:
                dg_kwargs["detect_language"] = True

            response = await asyncio.to_thread(
                dg_client.listen.v1.media.transcribe_file,
                **dg_kwargs,
            )
            segments = extract_segments_from_deepgram(meeting_id, response)
        except Exception as exc:
            if not has_real_groq:
                raise
            logger.warning("Deepgram failed (%s); falling back to Groq Whisper", exc)
            segments = await transcribe_with_groq(
                meeting_id, audio_bytes, content_type, ext, language=language
            )
    else:
        segments = await transcribe_with_groq(
            meeting_id, audio_bytes, content_type, ext, language=language
        )

    segments = apply_recall_speaker_names(segments, speaker_timeline or [], participants or [])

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
