import json
from typing import Any, Dict, List
from openai import OpenAI
from app.config import settings
from app.schemas import ActionItemOut, MeetingAnalysis

client = (
    OpenAI(api_key=settings.GROQ_API_KEY, base_url="https://api.groq.com/openai/v1")
    if settings.GROQ_API_KEY
    else None
)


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
        action_items.append(
            ActionItemOut(owner="Team", task="Review meeting notes and confirm next steps", deadline="End of week")
        )
    return MeetingAnalysis(
        summary=summary,
        decisions=["Aligned on next sprint priorities and ownership."],
        action_items=action_items[:5],
        sentiment_score=0.35,
        sentiment_label="positive",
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
                    '"action_items" (array of { "owner": string, "task": string, "deadline": string }), '
                    '"sentiment_score" (float between -1.0 and 1.0), '
                    '"sentiment_label" ("positive" | "neutral" | "negative" | "mixed").'
                ),
            },
            {"role": "user", "content": combined},
        ],
    )
    data = json.loads(final.choices[0].message.content or "{}")
    return MeetingAnalysis(**data)
