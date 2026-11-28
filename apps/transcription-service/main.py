import json
import uuid
from fastapi import FastAPI, File, Query, UploadFile
from pydantic_settings import BaseSettings, SettingsConfigDict
from deepgram import DeepgramClient
from motor.motor_asyncio import AsyncIOMotorClient
import nats


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env.local", extra="ignore")
    PORT: int = 5001
    DEEPGRAM_API_KEY: str
    NATS_URL: str = "nats://localhost:4222"
    MONGO_URL: str = "mongodb://localhost:27017"
    MONGO_DB: str = "nudge"


settings = Settings()
app = FastAPI(title="Nudge Transcription Service")
dg_client = DeepgramClient(api_key=settings.DEEPGRAM_API_KEY)
mongo_client = AsyncIOMotorClient(settings.MONGO_URL)
db = mongo_client[settings.MONGO_DB]


@app.get("/health")
async def health():
    return {"status": "ok", "service": "transcription-service"}


@app.post("/transcribe/file")
async def transcribe_file(
    meeting_id: str = Query(...),
    file: UploadFile = File(...),
):
    audio_bytes = await file.read()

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

    # Save to MongoDB (best-effort if Mongo is running)
    try:
        if segments:
            await db.transcripts.insert_many(segments)
    except Exception:
        pass

    # Publish to NATS (best-effort if NATS is running)
    try:
        nc = await nats.connect(settings.NATS_URL)
        for seg in segments:
            await nc.publish("transcript.chunk", json.dumps(seg).encode())
        await nc.close()
    except Exception:
        pass

    return {"meetingId": meeting_id, "segmentsCount": len(segments), "segments": segments}
