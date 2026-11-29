import asyncio
from contextlib import asynccontextmanager
import json
import logging
import uuid
from typing import Any, Dict, List, Optional
from fastapi import FastAPI
from pydantic import BaseModel
from pydantic_settings import BaseSettings, SettingsConfigDict
from openai import OpenAI
import nats
import psycopg2

logger = logging.getLogger("ai-service")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env.local", extra="ignore")
    PORT: int = 5002
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-20b"
    NATS_URL: str = "nats://localhost:4222"
    DATABASE_URL: str = ""


settings = Settings()
client = (
    OpenAI(api_key=settings.GROQ_API_KEY, base_url="https://api.groq.com/openai/v1")
    if settings.GROQ_API_KEY
    else None
)


class ActionItemOut(BaseModel):
    owner: str
    task: str
    deadline: str


class MeetingAnalysis(BaseModel):
    summary: List[str]
    decisions: List[str]
    action_items: List[ActionItemOut]


class AnalyzeRequest(BaseModel):
    meeting_id: str
    transcript: str
    segments: Optional[List[Dict[str, Any]]] = None


def chunk_text(text: str, max_chars: int = 6000) -> List[str]:
    return [text[i : i + max_chars] for i in range(0, len(text), max_chars)] or [""]


def compute_participants(segments: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    totals: Dict[str, int] = {}
    for seg in segments:
        speaker = str(seg.get("speaker") or "Speaker 0")
        dur = max(1, int(seg.get("endTimeMs", 0)) - int(seg.get("startTimeMs", 0)))
        totals[speaker] = totals.get(speaker, 0) + dur

    grand_total = sum(totals.values()) or 1
    return [
        {"name": speaker, "talkPct": round((dur / grand_total) * 100)}
        for speaker, dur in sorted(totals.items(), key=lambda x: -x[1])
    ]


def fallback_analyze(transcript: str) -> MeetingAnalysis:
    lines = [line.strip() for line in transcript.splitlines() if line.strip()]
    summary = lines[:3] if lines else ["Meeting transcript processed."]
    action_items: List[ActionItemOut] = []
    for line in lines:
        lower = line.lower()
        if any(kw in lower for kw in ("will ", "can you ", "action", "by friday", "by thursday", "follow up")):
            speaker = line.split(":", 1)[0].strip() if ":" in line else "Team"
            task = line.split(":", 1)[1].strip() if ":" in line else line
            action_items.append(ActionItemOut(owner=speaker, task=task, deadline="This week"))
    if not action_items:
        action_items.append(ActionItemOut(owner="Team", task="Review meeting notes and confirm next steps", deadline="End of week"))
    return MeetingAnalysis(
        summary=summary,
        decisions=["Aligned on next sprint priorities and ownership."],
        action_items=action_items[:5],
    )


def run_llm_analysis(transcript: str) -> MeetingAnalysis:
    if not client:
        return fallback_analyze(transcript)

    chunks = chunk_text(transcript)
    chunk_summaries: List[str] = []

    for chunk in chunks:
        resp = client.chat.completions.create(
            model=settings.GROQ_MODEL,
            messages=[
                {"role": "system", "content": "Summarize this meeting transcript segment in 3 concise bullet points."},
                {"role": "user", "content": chunk},
            ],
        )
        chunk_summaries.append(resp.choices[0].message.content or "")

    combined = "\n\n".join(chunk_summaries)
    final = client.chat.completions.create(
        model=settings.GROQ_MODEL,
        response_format={"type": "json_object"},
        messages=[
            {
                "role": "system",
                "content": (
                    "Return valid JSON with keys: "
                    '"summary" (string[]), "decisions" (string[]), '
                    '"action_items" (array of { "owner": string, "task": string, "deadline": string }).'
                ),
            },
            {"role": "user", "content": combined},
        ],
    )
    data = json.loads(final.choices[0].message.content or "{}")
    return MeetingAnalysis(**data)


def persist_to_postgres(
    meeting_id: str,
    analysis: MeetingAnalysis,
    participants: List[Dict[str, Any]],
) -> None:
    if not settings.DATABASE_URL:
        return
    summary_text = "\n".join(f"• {s}" for s in analysis.summary)
    if analysis.decisions:
        summary_text += "\n\nDecisions:\n" + "\n".join(f"• {d}" for d in analysis.decisions)

    conn = psycopg2.connect(settings.DATABASE_URL)
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE "Meeting"
                    SET "aiSummary" = %s, "status" = 'completed', "endedAt" = COALESCE("endedAt", NOW())
                    WHERE "id" = %s
                    """,
                    (summary_text, meeting_id),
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


async def process_meeting(
    meeting_id: str,
    transcript: str,
    segments: Optional[List[Dict[str, Any]]] = None,
    nc: Optional[Any] = None,
) -> Dict[str, Any]:
    analysis = await asyncio.to_thread(run_llm_analysis, transcript)
    participants = compute_participants(segments or [])
    try:
        await asyncio.to_thread(persist_to_postgres, meeting_id, analysis, participants)
    except Exception as exc:
        logger.warning("Failed persisting AI results to Postgres: %s", exc)

    summary_text = "\n".join(f"• {s}" for s in analysis.summary)
    payload = {
        "meetingId": meeting_id,
        "summary": summary_text,
        "decisions": analysis.decisions,
        "actionItems": [item.model_dump() for item in analysis.action_items],
        "participants": participants,
    }

    try:
        if nc is not None:
            await nc.publish("ai.complete", json.dumps(payload).encode())
            await nc.flush()
        else:
            conn = await nats.connect(settings.NATS_URL)
            await conn.publish("ai.complete", json.dumps(payload).encode())
            await conn.flush()
            await conn.close()
    except Exception:
        pass

    return {"analysis": analysis.model_dump(), "participants": participants, "summaryText": summary_text}


async def nats_subscriber_loop() -> None:
    while True:
        try:
            nc = await nats.connect(settings.NATS_URL)
            sub = await nc.subscribe("transcript.complete")
            logger.info("Connected to NATS and subscribed to transcript.complete")
            async for msg in sub.messages:
                try:
                    data = json.loads(msg.data.decode())
                    meeting_id = data.get("meetingId")
                    segments = data.get("segments") or []
                    transcript = data.get("transcript") or "\n".join(
                        f"{s.get('speaker', 'Speaker')}: {s.get('text', '')}" for s in segments
                    )
                    if meeting_id and transcript:
                        await process_meeting(meeting_id, transcript, segments, nc=nc)
                except Exception as exc:
                    logger.warning("Error processing transcript.complete message: %s", exc)
        except Exception:
            await asyncio.sleep(3)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(nats_subscriber_loop())
    yield
    task.cancel()


app = FastAPI(title="Nudge AI Pipeline Service", lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok", "service": "ai-service", "model": settings.GROQ_MODEL}


@app.post("/analyze", response_model=MeetingAnalysis)
async def analyze_meeting(req: AnalyzeRequest):
    result = await process_meeting(req.meeting_id, req.transcript, req.segments)
    return MeetingAnalysis(**result["analysis"])
