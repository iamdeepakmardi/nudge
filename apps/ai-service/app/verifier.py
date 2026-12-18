from __future__ import annotations

from typing import Any, Literal

from app.retrieval import tokenize
from app.schemas import ActionItemOut
from pydantic import BaseModel, Field

RecommendedAction = Literal["create", "skip_duplicate", "already_done", "review_ungrounded"]


class ExistingActionItem(BaseModel):
    id: str = ""
    owner: str = ""
    task: str
    done: bool = False


class VerifiedActionItem(BaseModel):
    owner: str
    task: str
    deadline: str
    grounding_score: float = Field(ge=0.0, le=1.0)
    owner_verified: bool
    evidence_quote: str = ""
    evidence_start_ms: int = 0
    is_duplicate: bool = False
    duplicate_of: str = ""
    duplicate_status: str = ""
    verified: bool
    recommended_action: RecommendedAction
    reason: str = ""


class VerificationSummary(BaseModel):
    total_extracted: int
    verified_count: int
    ungrounded_count: int
    duplicate_count: int
    already_done_count: int
    grounding_rate: float


class VerificationResult(BaseModel):
    items: list[VerifiedActionItem]
    approved_action_items: list[ActionItemOut]
    summary: VerificationSummary


def _token_jaccard(a: str, b: str) -> float:
    ta = set(tokenize(a))
    tb = set(tokenize(b))
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


def _find_best_evidence(
    task: str,
    transcript: str,
    segments: list[dict[str, Any]],
) -> tuple[float, str, int]:
    task_tokens = set(tokenize(task))
    if not task_tokens:
        return 0.0, "", 0

    transcript_tokens = set(tokenize(transcript))
    overall_overlap = len(task_tokens & transcript_tokens) / len(task_tokens)

    best_seg_score = 0.0
    best_quote = ""
    best_start_ms = 0

    for seg in segments:
        text = str(seg.get("text") or "")
        seg_tokens = set(tokenize(text))
        if not seg_tokens:
            continue
        score = len(task_tokens & seg_tokens) / len(task_tokens)
        if score > best_seg_score:
            best_seg_score = score
            best_quote = text
            best_start_ms = int(seg.get("startTimeMs") or 0)

    # Combine segment peak overlap and whole-transcript overlap so multi-turn tasks stay grounded.
    combined = round(min(1.0, max(best_seg_score, overall_overlap * 0.9)), 4)
    return combined, best_quote, best_start_ms


def _known_speakers(segments: list[dict[str, Any]], transcript: str) -> set[str]:
    names: set[str] = set()
    for seg in segments:
        speaker = str(seg.get("speaker") or "").strip().lower()
        if speaker:
            names.add(speaker)
    for line in transcript.splitlines():
        if ":" in line:
            prefix = line.split(":", 1)[0].strip().lower()
            if 1 < len(prefix) <= 40:
                names.add(prefix)
    return names


def _owner_matches(owner: str, speakers: set[str]) -> bool:
    norm = owner.strip().lower()
    if not norm or norm in ("team", "unassigned", "all", "everyone"):
        return False
    if not speakers:
        return False
    if norm in speakers:
        return True
    owner_tokens = set(tokenize(norm))
    if not owner_tokens:
        return False
    for speaker in speakers:
        if norm in speaker or speaker in norm:
            return True
        if owner_tokens & set(tokenize(speaker)):
            return True
    return False


def verify_and_deduplicate_actions(
    action_items: list[ActionItemOut],
    transcript: str,
    segments: list[dict[str, Any]] | None = None,
    existing_action_items: list[ExistingActionItem] | None = None,
    *,
    min_grounding: float = 0.25,
    dup_threshold: float = 0.60,
) -> VerificationResult:
    """Verify extracted action items against transcript evidence and deduplicate against self + prior items."""
    segs = segments or []
    existing = existing_action_items or []
    speakers = _known_speakers(segs, transcript)

    seen_accepted: list[str] = []
    verified_items: list[VerifiedActionItem] = []
    approved: list[ActionItemOut] = []

    verified_count = 0
    ungrounded_count = 0
    duplicate_count = 0
    already_done_count = 0

    for item in action_items:
        grounding_score, quote, start_ms = _find_best_evidence(item.task, transcript, segs)
        owner_ok = _owner_matches(item.owner, speakers)

        is_dup = False
        dup_of = ""
        dup_status = ""

        # Check against prior workspace/meeting action items first
        for ex in existing:
            sim = _token_jaccard(item.task, ex.task)
            if sim >= dup_threshold:
                is_dup = True
                dup_of = ex.id or ex.task
                dup_status = "done" if ex.done else "open"
                break

        # Check against already-accepted items from this same meeting
        if not is_dup:
            for prev_task in seen_accepted:
                if _token_jaccard(item.task, prev_task) >= dup_threshold:
                    is_dup = True
                    dup_of = prev_task
                    dup_status = "current_meeting"
                    break

        if is_dup and dup_status == "done":
            action: RecommendedAction = "already_done"
            reason = f"Matches completed action item ({dup_of})"
            is_verified = grounding_score >= min_grounding
            duplicate_count += 1
            already_done_count += 1
        elif is_dup:
            action = "skip_duplicate"
            reason = f"Duplicate of existing action item ({dup_of})"
            is_verified = grounding_score >= min_grounding
            duplicate_count += 1
        elif grounding_score < min_grounding:
            action = "review_ungrounded"
            reason = f"Low transcript grounding ({grounding_score:.2f} < {min_grounding:.2f})"
            is_verified = False
            ungrounded_count += 1
        else:
            action = "create"
            reason = "Grounded in transcript and unique"
            is_verified = True
            verified_count += 1
            seen_accepted.append(item.task)
            approved.append(item)

        verified_items.append(
            VerifiedActionItem(
                owner=item.owner,
                task=item.task,
                deadline=item.deadline,
                grounding_score=grounding_score,
                owner_verified=owner_ok,
                evidence_quote=quote,
                evidence_start_ms=start_ms,
                is_duplicate=is_dup,
                duplicate_of=dup_of,
                duplicate_status=dup_status,
                verified=is_verified,
                recommended_action=action,
                reason=reason,
            )
        )

    total = len(action_items)
    grounded_total = total - ungrounded_count
    grounding_rate = round(grounded_total / total, 4) if total else 1.0

    return VerificationResult(
        items=verified_items,
        approved_action_items=approved,
        summary=VerificationSummary(
            total_extracted=total,
            verified_count=verified_count,
            ungrounded_count=ungrounded_count,
            duplicate_count=duplicate_count,
            already_done_count=already_done_count,
            grounding_rate=grounding_rate,
        ),
    )
