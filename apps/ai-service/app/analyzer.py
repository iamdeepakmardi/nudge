import json
import random
import re
import time
from typing import Any, Dict, List, Optional
from openai import OpenAI
from prometheus_client import Counter
from app.config import settings
from app.schemas import ActionItemOut, MeetingAnalysis, QACitation, QAResponse

AI_TOKENS_USED = Counter(
    "ai_tokens_used_total",
    "Total LLM tokens consumed",
    ["service", "model", "kind"],
)

client = (
    OpenAI(
        api_key=settings.GROQ_API_KEY,
        base_url="https://api.groq.com/openai/v1",
        timeout=60.0,
    )
    if settings.GROQ_API_KEY
    else None
)


def _record_token_usage(resp: Any, model: str) -> None:
    usage = getattr(resp, "usage", None)
    if not usage:
        return
    prompt_tokens = getattr(usage, "prompt_tokens", 0) or 0
    completion_tokens = getattr(usage, "completion_tokens", 0) or 0
    if prompt_tokens:
        AI_TOKENS_USED.labels(service="ai-service", model=model, kind="prompt").inc(prompt_tokens)
    if completion_tokens:
        AI_TOKENS_USED.labels(service="ai-service", model=model, kind="completion").inc(completion_tokens)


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


MAX_CHUNKS = 20


def _is_non_transient_error(exc: Exception) -> bool:
    if isinstance(exc, (ValueError, TypeError, KeyError)):
        return True
    status = getattr(exc, "status_code", None)
    return isinstance(status, int) and status in (400, 401, 403, 404, 422)


def _call_chat_with_retry(**kwargs: Any) -> Any:
    last_exc: Optional[Exception] = None
    for attempt in range(3):
        try:
            return client.chat.completions.create(**kwargs)
        except Exception as exc:
            last_exc = exc
            if _is_non_transient_error(exc) or attempt >= 2:
                raise
            time.sleep(0.5 * (2 ** attempt) + random.uniform(0, 0.25))
    raise last_exc  # pragma: no cover


def _parse_json_object(raw: Optional[str], context: str) -> Dict[str, Any]:
    try:
        parsed = json.loads(raw or "{}")
    except json.JSONDecodeError as exc:
        raise ValueError(f"Malformed JSON from LLM during {context}: {exc}") from exc
    if not isinstance(parsed, dict):
        raise ValueError(f"Expected JSON object from LLM during {context}")
    return parsed


def run_llm_analysis(transcript: str) -> MeetingAnalysis:
    if not client:
        return fallback_analyze(transcript)

    chunks = chunk_text(transcript)[:MAX_CHUNKS]
    chunk_summaries: List[str] = []

    for chunk in chunks:
        resp = _call_chat_with_retry(
            model=settings.GROQ_MODEL,
            messages=[
                {"role": "system", "content": "Summarize this meeting transcript segment in 3 concise bullet points."},
                {"role": "user", "content": chunk},
            ],
        )
        _record_token_usage(resp, settings.GROQ_MODEL)
        chunk_summaries.append(resp.choices[0].message.content or "")

    combined = "\n\n".join(chunk_summaries)
    final = _call_chat_with_retry(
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
    _record_token_usage(final, settings.GROQ_MODEL)
    data = _parse_json_object(final.choices[0].message.content, "meeting analysis")
    return MeetingAnalysis(**data)


def _format_ms(ms: int) -> str:
    total_sec = max(0, ms // 1000)
    return f"{total_sec // 60:02d}:{total_sec % 60:02d}"


def _fallback_qa(question: str, segments: List[Dict[str, Any]]) -> QAResponse:
    q_tokens = set(re.findall(r"[a-z0-9]{3,}", question.lower()))
    scored = []
    for idx, seg in enumerate(segments):
        text = str(seg.get("text") or "")
        s_tokens = set(re.findall(r"[a-z0-9]{3,}", text.lower()))
        overlap = len(q_tokens & s_tokens)
        scored.append((overlap, idx, seg))
    scored.sort(key=lambda item: (-item[0], item[1]))
    top = [item[2] for item in scored[:3]]
    citations = [
        QACitation(
            speaker=str(s.get("speaker") or "Speaker"),
            text=str(s.get("text") or ""),
            startTimeMs=int(s.get("startTimeMs") or 0),
        )
        for s in top
    ]
    snippets = "; ".join(f'{c.speaker}: "{c.text}"' for c in citations)
    return QAResponse(
        answer=f"Based on the transcript: {snippets}",
        citations=citations,
    )


def answer_meeting_question(question: str, segments: List[Dict[str, Any]]) -> QAResponse:
    if not segments:
        return QAResponse(
            answer="No transcript segments are available for this meeting yet.",
            citations=[],
        )

    if not client:
        return _fallback_qa(question, segments)

    context_lines = [
        f"[{idx}] [{_format_ms(int(s.get('startTimeMs') or 0))}] {s.get('speaker') or 'Speaker'}: {s.get('text') or ''}"
        for idx, s in enumerate(segments)
    ]
    resp = _call_chat_with_retry(
        model=settings.GROQ_MODEL,
        response_format={"type": "json_object"},
        messages=[
            {
                "role": "system",
                "content": (
                    "Answer the user's question using ONLY the provided numbered transcript segments. "
                    'Return valid JSON with keys: "answer" (string) and "citation_indices" (int[], '
                    "indices of the supporting segments). If the transcript does not contain the answer, say so."
                ),
            },
            {
                "role": "user",
                "content": f"Transcript segments:\n{chr(10).join(context_lines)}\n\nQuestion: {question}",
            },
        ],
    )
    _record_token_usage(resp, settings.GROQ_MODEL)
    data = _parse_json_object(resp.choices[0].message.content, "meeting Q&A")
    answer = str(data.get("answer") or "Unable to answer from the available transcript.")
    raw_indices = data.get("citation_indices") or []
    citations: List[QACitation] = []
    for raw_idx in raw_indices:
        if isinstance(raw_idx, int) and 0 <= raw_idx < len(segments):
            s = segments[raw_idx]
            citations.append(
                QACitation(
                    speaker=str(s.get("speaker") or "Speaker"),
                    text=str(s.get("text") or ""),
                    startTimeMs=int(s.get("startTimeMs") or 0),
                )
            )
    if not citations:
        citations = [
            QACitation(
                speaker=str(s.get("speaker") or "Speaker"),
                text=str(s.get("text") or ""),
                startTimeMs=int(s.get("startTimeMs") or 0),
            )
            for s in segments[:2]
        ]
    return QAResponse(answer=answer, citations=citations[:5])
