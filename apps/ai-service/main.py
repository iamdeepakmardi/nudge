import json
from typing import List
from fastapi import FastAPI
from pydantic import BaseModel
from pydantic_settings import BaseSettings, SettingsConfigDict
from openai import OpenAI


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env.local", extra="ignore")
    PORT: int = 5002
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-20b"
    NATS_URL: str = "nats://localhost:4222"


settings = Settings()
app = FastAPI(title="Nudge AI Pipeline Service")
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


def chunk_text(text: str, max_chars: int = 6000) -> List[str]:
    return [text[i : i + max_chars] for i in range(0, len(text), max_chars)] or [""]


@app.get("/health")
async def health():
    return {"status": "ok", "service": "ai-service", "model": settings.GROQ_MODEL}


@app.post("/analyze", response_model=MeetingAnalysis)
async def analyze_meeting(req: AnalyzeRequest):
    if not client:
        return MeetingAnalysis(
            summary=["GROQ_API_KEY not configured yet."],
            decisions=[],
            action_items=[],
        )

    chunks = chunk_text(req.transcript)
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
