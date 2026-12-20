from __future__ import annotations

from typing import Any

from app.retrieval import tokenize
from app.verifier import verify_and_deduplicate_actions
from app.schemas import ActionItemOut


def _overlap_ratio(a: str, b: str) -> float:
    ta = set(tokenize(a))
    tb = set(tokenize(b))
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / min(len(ta), len(tb))


def _owner_match(pred_owner: str, exp_owner: str) -> bool:
    po = set(tokenize(pred_owner))
    eo = set(tokenize(exp_owner))
    if not po or not eo:
        return False
    return bool(po & eo)


def score_action_items(
    predicted: list[ActionItemOut],
    expected: list[dict[str, Any]],
    match_threshold: float = 0.45,
) -> dict[str, float]:
    if not expected and not predicted:
        return {"precision": 1.0, "recall": 1.0, "f1": 1.0, "owner_accuracy": 1.0}
    if not expected:
        return {"precision": 0.0, "recall": 1.0, "f1": 0.0, "owner_accuracy": 0.0}
    if not predicted:
        return {"precision": 0.0, "recall": 0.0, "f1": 0.0, "owner_accuracy": 0.0}

    used_exp: set[int] = set()
    matched = 0
    owner_ok = 0

    for pred in predicted:
        best_idx = -1
        best_score = 0.0
        for idx, exp in enumerate(expected):
            if idx in used_exp:
                continue
            sim = _overlap_ratio(pred.task, str(exp.get("task") or ""))
            if sim > best_score:
                best_score = sim
                best_idx = idx
        if best_idx >= 0 and best_score >= match_threshold:
            used_exp.add(best_idx)
            matched += 1
            if _owner_match(pred.owner, str(expected[best_idx].get("owner") or "")):
                owner_ok += 1

    precision = matched / len(predicted)
    recall = matched / len(expected)
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    owner_accuracy = (owner_ok / matched) if matched > 0 else 0.0
    return {
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "owner_accuracy": round(owner_accuracy, 4),
    }


def score_decisions(
    predicted: list[str],
    expected: list[str],
    match_threshold: float = 0.40,
) -> float:
    if not expected:
        return 1.0
    if not predicted:
        return 0.0
    hits = sum(
        1
        for exp in expected
        if max((_overlap_ratio(pred, exp) for pred in predicted), default=0.0) >= match_threshold
    )
    return round(hits / len(expected), 4)


def score_grounding(
    predicted_items: list[ActionItemOut],
    transcript: str,
    segments: list[dict[str, Any]],
) -> dict[str, float]:
    report = verify_and_deduplicate_actions(predicted_items, transcript, segments)
    grounding_rate = report.summary.grounding_rate
    return {
        "grounding_rate": round(grounding_rate, 4),
        "hallucination_rate": round(1.0 - grounding_rate, 4),
    }


def score_summary(summary: list[str], transcript: str) -> dict[str, float]:
    summary_text = " ".join(summary).strip()
    if not summary_text:
        return {"summary_grounding": 0.0, "compression_ratio": 0.0}
    s_toks = set(tokenize(summary_text))
    t_toks = set(tokenize(transcript))
    grounding = (len(s_toks & t_toks) / len(s_toks)) if s_toks else 0.0
    compression = len(summary_text) / max(1, len(transcript))
    return {
        "summary_grounding": round(grounding, 4),
        "compression_ratio": round(compression, 4),
    }


def score_qa(
    answer: str,
    citations: list[dict[str, Any]],
    expected_keywords: list[str],
    expected_speaker: str,
) -> dict[str, float]:
    combined = (
        answer
        + " "
        + " ".join(str(c.get("text") or "") for c in citations)
    ).lower()
    hits = sum(1 for kw in expected_keywords if kw.lower() in combined)
    keyword_recall = (hits / len(expected_keywords)) if expected_keywords else 1.0
    speaker_match = 1.0 if any(
        expected_speaker.lower() in str(c.get("speaker") or "").lower()
        for c in citations
    ) else 0.0
    return {
        "qa_keyword_recall": round(keyword_recall, 4),
        "qa_speaker_hit": speaker_match,
        "qa_has_citations": 1.0 if citations else 0.0,
    }
