from __future__ import annotations

import json
import random
import re
import time
from typing import Any

from app.config import settings
from app.retrieval import retrieve_relevant_segments
from app.schemas import (
    ActionItemOut,
    ChapterOut,
    MeetingAnalysis,
    QACitation,
    QAResponse,
    TranslateResponse,
    TranslateSegmentIn,
)
from openai import OpenAI
from prometheus_client import Counter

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


def chunk_text(text: str, max_chars: int = 6000) -> list[str]:
    return [text[i : i + max_chars] for i in range(0, len(text), max_chars)] or [""]


def compute_participants(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    totals: dict[str, int] = {}
    for seg in segments:
        speaker = str(seg.get("speaker") or "Speaker 0")
        dur = max(1, int(seg.get("endTimeMs", 0)) - int(seg.get("startTimeMs", 0)))
        totals[speaker] = totals.get(speaker, 0) + dur

    grand_total = sum(totals.values()) or 1
    return [
        {"name": speaker, "talkPct": round((dur / grand_total) * 100)}
        for speaker, dur in sorted(totals.items(), key=lambda x: -x[1])
    ]


def compute_topic_matches(
    segments: list[dict[str, Any]],
    trackers: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for tracker in trackers:
        keywords = [str(k).strip() for k in (tracker.get("keywords") or []) if str(k).strip()]
        matches: list[dict[str, Any]] = []
        for seg in segments:
            text = str(seg.get("text") or "")
            lower_text = text.lower()
            for kw in keywords:
                pattern = rf"\b{re.escape(kw.lower())}\b" if kw.isalnum() else re.escape(kw.lower())
                if re.search(pattern, lower_text):
                    matches.append(
                        {
                            "keyword": kw,
                            "segmentId": seg.get("id"),
                            "speaker": str(seg.get("speaker") or "Speaker"),
                            "text": text,
                            "startTimeMs": int(seg.get("startTimeMs") or 0),
                        }
                    )
                    break
        results.append(
            {
                "trackerId": str(tracker.get("id") or ""),
                "name": str(tracker.get("name") or ""),
                "color": str(tracker.get("color") or "#f97316"),
                "count": len(matches),
                "matches": matches,
            }
        )
    return results


def fallback_analyze(
    transcript: str,
    segments: list[dict[str, Any]] | None = None,
) -> MeetingAnalysis:
    lines = [line.strip() for line in transcript.splitlines() if line.strip()]
    summary = lines[:3] if lines else ["Meeting transcript processed."]
    action_items: list[ActionItemOut] = []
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
    start_ms = int(segments[0].get("startTimeMs", 0)) if segments else 0
    end_ms = int(segments[-1].get("endTimeMs", start_ms + 1000)) if segments else 60000
    chapters = [
        ChapterOut(
            title="Meeting Overview",
            summary=summary[0] if summary else "Meeting discussion.",
            startTimeMs=start_ms,
            endTimeMs=max(start_ms, end_ms),
        )
    ]
    return MeetingAnalysis(
        summary=summary,
        decisions=["Aligned on next sprint priorities and ownership."],
        action_items=action_items[:5],
        chapters=chapters,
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
    if client is None:
        raise RuntimeError("OpenAI client is not configured")
    last_exc: Exception | None = None
    for attempt in range(3):
        try:
            return client.chat.completions.create(**kwargs)
        except Exception as exc:
            last_exc = exc
            if _is_non_transient_error(exc) or attempt >= 2:
                raise
            time.sleep(0.5 * (2 ** attempt) + random.uniform(0, 0.25))
    if last_exc is not None:  # pragma: no cover
        raise last_exc
    raise RuntimeError("Chat completion retry failed")  # pragma: no cover


def _parse_json_object(raw: str | None, context: str) -> dict[str, Any]:
    try:
        parsed = json.loads(raw or "{}")
    except json.JSONDecodeError as exc:
        raise ValueError(f"Malformed JSON from LLM during {context}: {exc}") from exc
    if not isinstance(parsed, dict):
        raise ValueError(f"Expected JSON object from LLM during {context}")  # noqa: TRY004
    return parsed


def run_llm_analysis(
    transcript: str,
    output_language: str | None = None,
    template_prompt: str | None = None,
    segments: list[dict[str, Any]] | None = None,
) -> MeetingAnalysis:
    if not client:
        return fallback_analyze(transcript, segments=segments)

    source_text = (
        "\n".join(
            f"[{_format_ms(int(s.get('startTimeMs', 0)))} | {int(s.get('startTimeMs', 0))}ms] "
            f"{s.get('speaker', 'Speaker')}: {s.get('text', '')}"
            for s in segments
        )
        if segments
        else transcript
    )

    chunks = chunk_text(source_text)[:MAX_CHUNKS]
    if len(chunks) == 1:
        # Single-pass extraction preserves exact speaker attribution, handoffs,
        # and mid-meeting reversals that a map-reduce bullet summary would lose.
        combined = chunks[0]
    else:
        chunk_summaries: list[str] = []
        for chunk in chunks:
            resp = _call_chat_with_retry(
                model=settings.GROQ_MODEL,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            "Summarize this meeting transcript segment in 3-5 concise bullet points. "
                            "Preserve exact speaker names, ownership handoffs, final decisions after any reversals, "
                            "deadlines, and timestamps (in ms)."
                        ),
                    },
                    {"role": "user", "content": chunk},
                ],
            )
            _record_token_usage(resp, settings.GROQ_MODEL)
            chunk_summaries.append(resp.choices[0].message.content or "")
        combined = "\n\n".join(chunk_summaries)

    lang_instruction = (
        f" Write all values of summary, decisions, chapters, and action_items (task/deadline) in language '{output_language}'."
        if output_language and output_language != "auto"
        else ""
    )
    template_instruction = f" Follow this meeting template focus: {template_prompt.strip()}" if template_prompt else ""

    final = _call_chat_with_retry(
        model=settings.GROQ_MODEL,
        response_format={"type": "json_object"},
        messages=[
            {
                "role": "system",
                "content": (
                    "Return valid JSON with ALL of these exact keys: "
                    '"summary" (string[]), "decisions" (string[]), '
                    '"action_items" (array of { "owner": string, "task": string, "deadline": string }), '
                    '"chapters" (array of { "title": string, "summary": string, "startTimeMs": int, "endTimeMs": int }), '
                    '"sentiment_score" (float between -1.0 and 1.0), '
                    '"sentiment_label" ("positive" | "neutral" | "negative" | "mixed"). '
                    "Rules: "
                    "(1) Always include decisions and action_items keys, using [] if none exist. "
                    "(2) Mid-meeting reversals: only include the FINAL agreed decision/task, never superseded proposals. "
                    "(3) Implicit ownership/handoffs: assign each action item to the speaker who actually accepted responsibility, not whoever originally raised it. "
                    "(4) Brainstorms/no-decision calls: return [] for decisions and action_items if no firm commitments were made—never invent follow-up tasks from casual ideas or 'sleep on it'. "
                    "(5) Stay strictly grounded in the transcript."
                    f"{template_instruction}{lang_instruction}"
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


def _fallback_qa(question: str, segments: list[dict[str, Any]]) -> QAResponse:
    retrieved = retrieve_relevant_segments(
        question, segments, top_k=3, window=0, sort_by="relevance"
    )
    top = [item.segment for item in retrieved]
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


def answer_meeting_question(
    question: str,
    segments: list[dict[str, Any]],
    *,
    top_k: int = 10,
    window: int = 1,
) -> QAResponse:
    if not segments:
        return QAResponse(
            answer="No transcript segments are available for this meeting yet.",
            citations=[],
        )

    if not client:
        return _fallback_qa(question, segments)

    retrieved = retrieve_relevant_segments(
        question, segments, top_k=top_k, window=window
    )
    context_lines = [
        f"[{r.orig_index}] [{_format_ms(int(r.segment.get('startTimeMs') or 0))}] "
        f"{r.segment.get('speaker') or 'Speaker'}: {r.segment.get('text') or ''}"
        for r in retrieved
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
    citations: list[QACitation] = []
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
                speaker=str(r.segment.get("speaker") or "Speaker"),
                text=str(r.segment.get("text") or ""),
                startTimeMs=int(r.segment.get("startTimeMs") or 0),
            )
            for r in retrieved[:2]
        ]
    return QAResponse(answer=answer, citations=citations[:5])


def translate_meeting_content(
    target_language: str,
    summary: list[str],
    decisions: list[str],
    action_items: list[dict[str, Any]],
    segments: list[dict[str, Any]],
) -> TranslateResponse:
    if not client:
        return TranslateResponse(
            target_language=target_language,
            summary=summary,
            decisions=decisions,
            action_items=[ActionItemOut(**item) for item in action_items],
            segments=[TranslateSegmentIn(**seg) for seg in segments],
        )

    payload = {
        "summary": summary,
        "decisions": decisions,
        "action_items": action_items,
        "segments": [{"id": s.get("id"), "speaker": s.get("speaker"), "text": s.get("text")} for s in segments[:60]],
    }
    resp = _call_chat_with_retry(
        model=settings.GROQ_MODEL,
        response_format={"type": "json_object"},
        messages=[
            {
                "role": "system",
                "content": (
                    f"Translate all human-readable text in the JSON into language '{target_language}'. "
                    "Preserve the exact JSON keys and array lengths: "
                    '"summary" (string[]), "decisions" (string[]), '
                    '"action_items" (array of { "owner": string, "task": string, "deadline": string }), '
                    '"segments" (array of { "id": string|null, "speaker": string, "text": string }).'
                ),
            },
            {"role": "user", "content": json.dumps(payload)},
        ],
    )
    _record_token_usage(resp, settings.GROQ_MODEL)
    data = _parse_json_object(resp.choices[0].message.content, "meeting translation")
    translated_segs = []
    raw_segs = data.get("segments") or []
    for idx, orig in enumerate(segments):
        t_text = (
            str(raw_segs[idx].get("text"))
            if idx < len(raw_segs) and isinstance(raw_segs[idx], dict) and raw_segs[idx].get("text")
            else str(orig.get("text") or "")
        )
        translated_segs.append(
            TranslateSegmentIn(
                id=orig.get("id"),
                speaker=str(orig.get("speaker") or "Speaker"),
                text=t_text,
                startTimeMs=int(orig.get("startTimeMs") or 0),
            )
        )

    raw_action_items = data.get("action_items")
    safe_action_items: list[ActionItemOut] = []
    source_items = raw_action_items if isinstance(raw_action_items, list) else action_items
    for item in source_items:
        if not isinstance(item, dict):
            continue
        task = str(item.get("task") or "").strip()
        if not task:
            continue
        safe_action_items.append(
            ActionItemOut(
                owner=str(item.get("owner") or "Unassigned"),
                task=task,
                deadline=str(item.get("deadline") or "TBD"),
            )
        )

    return TranslateResponse(
        target_language=target_language,
        summary=[str(x) for x in (data.get("summary") or summary)],
        decisions=[str(x) for x in (data.get("decisions") or decisions)],
        action_items=safe_action_items,
        segments=translated_segs,
    )
