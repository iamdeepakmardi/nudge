# Phase 6 — Python + FastAPI + Deepgram

## 1. Core Concepts
- **`asyncio`**: Non-blocking `async def` / `await` lets one Python process handle concurrent audio streams, Deepgram calls, MongoDB writes, and NATS publishes.
- **FastAPI + Pydantic**: Async web framework with automatic `/docs` (OpenAPI) and runtime validation via `BaseSettings` / `BaseModel`.
- **Deepgram + Diarization**: `nova-2` with `diarize=True` and `smart_format=True` returns speaker-labelled utterances with timestamps and confidence scores.

## 2. What We Built
- [apps/transcription-service/main.py](file:///Users/deepakmardi/dev/motivecho/apps/transcription-service/main.py) — FastAPI app on port `5001` with `/health` and `POST /transcribe/file?meeting_id=...` (Deepgram → MongoDB → NATS `transcript.chunk`).
