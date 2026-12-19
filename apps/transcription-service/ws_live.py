from __future__ import annotations

import asyncio
import json
import uuid
from typing import Any

import nats
import websockets
from auth import verify_jwt_token, verify_meeting_access_sync
from config import capture_backend_error, has_real_deepgram, has_real_groq, settings
from db_sync import save_and_publish_segments
from fastapi import WebSocket, WebSocketDisconnect
from providers import transcribe_with_groq
from storage import s3_storage

MAX_WS_AUDIO_BYTES = 200 * 1024 * 1024  # 200 MB


async def _safe_publish_chunk(nc: Any, seg: dict[str, Any]) -> None:
    if not nc:
        return
    try:
        await nc.publish("transcript.chunk", json.dumps(seg).encode())
    except Exception as exc:
        capture_backend_error("nats_publish_chunk", exc, meetingId=seg.get("meetingId"))


async def handle_ws_transcribe_live(websocket: WebSocket, meeting_id: str) -> None:
    """
    Real-time browser audio streaming endpoint.
    Accepts binary audio chunks from MediaRecorder, proxies to Deepgram live WebSocket
    (or Groq fallback), emits transcript.chunk events to NATS, and on close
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
    final_segments: list[dict[str, Any]] = []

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
                        await _safe_publish_chunk(nc, seg)
                        await websocket.send_json({"type": "transcript.chunk", "payload": seg})

                reader_task = asyncio.create_task(forward_from_deepgram())
                try:
                    while True:
                        msg = await websocket.receive()
                        if msg.get("type") == "websocket.disconnect":
                            break
                        if "bytes" in msg and msg["bytes"]:
                            chunk = msg["bytes"]
                            if len(audio_buffer) + len(chunk) > MAX_WS_AUDIO_BYTES:
                                await websocket.close(code=1009, reason="Audio stream too large")
                                break
                            audio_buffer.extend(chunk)
                            await dg_ws.send(chunk)
                        elif "text" in msg and msg["text"] == "STOP":
                            await dg_ws.send(json.dumps({"type": "CloseStream"}))
                            try:
                                await asyncio.wait_for(reader_task, timeout=2.0)
                            except (TimeoutError, asyncio.CancelledError):
                                pass
                            break
                except WebSocketDisconnect:
                    pass
                finally:
                    if not reader_task.done():
                        reader_task.cancel()
        except Exception as exc:
            capture_backend_error("deepgram_ws", exc, meetingId=meeting_id)
            if not final_segments:
                used_deepgram_ws = False

    if not used_deepgram_ws and has_real_groq:
        try:
            while True:
                msg = await websocket.receive()
                if msg.get("type") == "websocket.disconnect":
                    break
                if "bytes" in msg and msg["bytes"]:
                    chunk = msg["bytes"]
                    if len(audio_buffer) + len(chunk) > MAX_WS_AUDIO_BYTES:
                        await websocket.close(code=1009, reason="Audio stream too large")
                        break
                    audio_buffer.extend(chunk)
                elif "text" in msg and msg["text"] == "STOP":
                    break
        except WebSocketDisconnect:
            pass

        if audio_buffer:
            try:
                final_segments = await transcribe_with_groq(
                    meeting_id, bytes(audio_buffer), "audio/webm", "webm"
                )
                for seg in final_segments:
                    await _safe_publish_chunk(nc, seg)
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
