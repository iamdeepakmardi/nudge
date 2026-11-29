import asyncio
import json
import uuid
from typing import Any, List
from fastapi import FastAPI, File, Query, UploadFile
from pydantic import BaseModel
from pydantic_settings import BaseSettings, SettingsConfigDict
from deepgram import DeepgramClient
from motor.motor_asyncio import AsyncIOMotorClient
import nats


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env.local", extra="ignore")
    PORT: int = 5001
    DEEPGRAM_API_KEY: str = ""
    NATS_URL: str = "nats://localhost:4222"
    MONGO_URL: str = "mongodb://localhost:27017"
    MONGO_DB: str = "nudge"


settings = Settings()
app = FastAPI(title="Nudge Transcription Service")

has_real_deepgram = bool(settings.DEEPGRAM_API_KEY and settings.DEEPGRAM_API_KEY != "dev-placeholder")
dg_client = DeepgramClient(api_key=settings.DEEPGRAM_API_KEY) if has_real_deepgram else None
mongo_client = AsyncIOMotorClient(settings.MONGO_URL)
db = mongo_client[settings.MONGO_DB]

DEMO_UTTERANCES = [
    ("Speaker 0", "Thanks everyone for joining the Q3 product sync. Let's review the onboarding funnel metrics first.", 0, 5200),
    ("Speaker 1", "Activation rate climbed from 38% to 46% after we shipped the interactive checklist on Tuesday.", 5400, 11200),
    ("Speaker 2", "That's great. One blocker we noticed is SSO setup taking too long for enterprise workspaces.", 11500, 17300),
    ("Speaker 0", "Agreed. Alex, can you own simplifying the SAML metadata flow by Friday?", 17600, 22400),
    ("Speaker 1", "Sure, I'll pair with Maya on the API gateway validation and have a PR up by Thursday.", 22700, 28500),
    ("Speaker 2", "And I'll update the customer-facing docs and send the rollout summary in Slack.", 28800, 34100),
]


class SeedSegmentsRequest(BaseModel):
    segments: List[dict[str, Any]]


async def save_and_publish_segments(meeting_id: str, segments: List[dict[str, Any]], stream_delay_s: float = 0.0) -> None:
    # Copy dicts so Motor's insert_many adding _id: ObjectId(...) never mutates our response/NATS dicts
    try:
        if segments:
            await db.transcripts.delete_many({"meetingId": meeting_id})
            await db.transcripts.insert_many([dict(seg) for seg in segments])
    except Exception:
        pass

    try:
        nc = await nats.connect(settings.NATS_URL)
        for seg in segments:
            await nc.publish("transcript.chunk", json.dumps(seg).encode())
            if stream_delay_s > 0:
                await asyncio.sleep(stream_delay_s)
        await nc.publish(
            "transcript.complete",
            json.dumps({"meetingId": meeting_id, "segments": segments}).encode(),
        )
        await nc.flush()
        await nc.close()
    except Exception:
        pass


@app.get("/health")
async def health():
    return {"status": "ok", "service": "transcription-service", "deepgramConfigured": has_real_deepgram}


@app.get("/transcripts/{meeting_id}")
async def get_transcripts(meeting_id: str):
    try:
        cursor = db.transcripts.find({"meetingId": meeting_id}, {"_id": 0}).sort("startTimeMs", 1)
        segments = await cursor.to_list(length=1000)
        return {"meetingId": meeting_id, "segments": segments}
    except Exception:
        return {"meetingId": meeting_id, "segments": []}


@app.post("/transcripts/{meeting_id}")
async def save_transcripts(meeting_id: str, req: SeedSegmentsRequest):
    segments = [{**seg, "meetingId": meeting_id} for seg in req.segments]
    try:
        if segments:
            await db.transcripts.delete_many({"meetingId": meeting_id})
            await db.transcripts.insert_many([dict(seg) for seg in segments])
    except Exception:
        pass
    return {"meetingId": meeting_id, "segmentsCount": len(segments)}


@app.post("/transcribe/demo")
async def transcribe_demo(meeting_id: str = Query(...)):
    segments = [
        {
            "id": str(uuid.uuid4()),
            "meetingId": meeting_id,
            "speaker": speaker,
            "text": text,
            "startTimeMs": start_ms,
            "endTimeMs": end_ms,
            "confidence": 0.98,
            "isFinal": True,
        }
        for speaker, text, start_ms, end_ms in DEMO_UTTERANCES
    ]
    await save_and_publish_segments(meeting_id, segments, stream_delay_s=0.15)
    return {"meetingId": meeting_id, "segmentsCount": len(segments), "segments": segments}


@app.post("/transcribe/file")
async def transcribe_file(
    meeting_id: str = Query(...),
    file: UploadFile = File(...),
):
    audio_bytes = await file.read()

    if dg_client and audio_bytes:
        response = dg_client.listen.v1.media.transcribe_file(
            request=audio_bytes,
            model="nova-2",
            smart_format=True,
            diarize=True,
        )
        utterances = response.results.utterances or []
        segments = [
            {
                "id": str(uuid.uuid4()),
                "meetingId": meeting_id,
                "speaker": f"Speaker {u.speaker}",
                "text": u.transcript,
                "startTimeMs": int(u.start * 1000),
                "endTimeMs": int(u.end * 1000),
                "confidence": float(u.confidence),
                "isFinal": True,
            }
            for u in utterances
        ]
    else:
        # Fallback to demo utterances when DEEPGRAM_API_KEY is not configured
        segments = [
            {
                "id": str(uuid.uuid4()),
                "meetingId": meeting_id,
                "speaker": speaker,
                "text": text,
                "startTimeMs": start_ms,
                "endTimeMs": end_ms,
                "confidence": 0.96,
                "isFinal": True,
            }
            for speaker, text, start_ms, end_ms in DEMO_UTTERANCES
        ]

    await save_and_publish_segments(meeting_id, segments)
    return {"meetingId": meeting_id, "segmentsCount": len(segments), "segments": segments}
