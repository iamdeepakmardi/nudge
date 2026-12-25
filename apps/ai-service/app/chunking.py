from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class MeetingChunk:
    chunk_index: int
    meeting_id: str
    content: str
    speaker: str | None = None
    start_time_ms: int = 0
    end_time_ms: int = 0
    source_segment_ids: list[str] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)


def _int_value(value: Any, default: int = 0) -> int:
    try:
        return int(value) if value is not None else default
    except (TypeError, ValueError):
        return default


def _format_line(speaker: str | None, text: str) -> str:
    clean_text = text.strip()
    if not clean_text:
        return ""
    if speaker and speaker.strip():
        return f"{speaker.strip()}: {clean_text}"
    return clean_text


def _split_long_text(text: str, max_chars: int, overlap_chars: int) -> list[str]:
    if len(text) <= max_chars:
        return [text]

    parts: list[str] = []
    start = 0
    length = len(text)
    safe_overlap = max(0, min(overlap_chars, max_chars - 1))

    while start < length:
        end = min(start + max_chars, length)
        if end < length:
            split_at = text.rfind(" ", start + max_chars // 2, end)
            if split_at > start:
                end = split_at

        piece = text[start:end].strip()
        if piece:
            parts.append(piece)

        if end >= length:
            break

        next_start = max(start + 1, end - safe_overlap)
        if next_start < end:
            # Prefer starting overlap on a word boundary when possible.
            ws = text.find(" ", next_start, end)
            if ws != -1 and ws + 1 < end:
                next_start = ws + 1
        start = next_start

    return parts


def _build_chunk(
    chunk_index: int,
    meeting_id: str,
    entries: list[dict[str, Any]],
    extra_metadata: dict[str, Any] | None = None,
) -> MeetingChunk:
    content = "\n".join(e["line"] for e in entries)
    speakers: list[str] = []
    for e in entries:
        sp = e["speaker"]
        if sp and sp not in speakers:
            speakers.append(sp)
    speaker = speakers[0] if len(speakers) == 1 else (speakers[0] if speakers else None)
    start_time_ms = min(e["start_time_ms"] for e in entries)
    end_time_ms = max(e["end_time_ms"] for e in entries)
    source_segment_ids: list[str] = []
    orig_indices: list[int] = []
    for e in entries:
        sid = e["id"]
        if sid and sid not in source_segment_ids:
            source_segment_ids.append(sid)
        idx = e["orig_index"]
        if idx not in orig_indices:
            orig_indices.append(idx)

    metadata: dict[str, Any] = {
        "orig_indices": orig_indices,
        "segment_count": len(entries),
        "speakers": speakers,
    }
    if extra_metadata:
        metadata.update(extra_metadata)

    return MeetingChunk(
        chunk_index=chunk_index,
        meeting_id=meeting_id,
        content=content,
        speaker=speaker,
        start_time_ms=start_time_ms,
        end_time_ms=end_time_ms,
        source_segment_ids=source_segment_ids,
        metadata=metadata,
    )


def chunk_segments(
    meeting_id: str,
    segments: list[dict[str, Any]],
    max_chars: int = 800,
    overlap_chars: int = 150,
) -> list[MeetingChunk]:
    """Split transcript segments into overlapping, speaker- and timestamp-aware chunks."""
    if not segments:
        return []
    if max_chars <= 0:
        raise ValueError("max_chars must be positive")
    safe_overlap = max(0, min(overlap_chars, max_chars - 1))

    entries: list[dict[str, Any]] = []
    for idx, seg in enumerate(segments):
        raw_text = seg.get("text")
        if not isinstance(raw_text, str) or not raw_text.strip():
            continue
        raw_speaker = seg.get("speaker")
        speaker = raw_speaker.strip() if isinstance(raw_speaker, str) and raw_speaker.strip() else None
        line = _format_line(speaker, raw_text)
        start_ms = _int_value(seg.get("startTimeMs", seg.get("start_time_ms", 0)), 0)
        end_ms = _int_value(seg.get("endTimeMs", seg.get("end_time_ms", start_ms)), start_ms)
        if end_ms < start_ms:
            end_ms = start_ms
        seg_id = seg.get("id")
        sid = str(seg_id) if seg_id is not None and str(seg_id) else ""

        if len(line) > max_chars:
            prefix = f"{speaker}: " if speaker else ""
            body_max = max(1, max_chars - len(prefix))
            parts = _split_long_text(raw_text.strip(), body_max, safe_overlap)
            for part_idx, part in enumerate(parts):
                entries.append(
                    {
                        "line": f"{prefix}{part}" if prefix else part,
                        "speaker": speaker,
                        "start_time_ms": start_ms,
                        "end_time_ms": end_ms,
                        "id": sid,
                        "orig_index": idx,
                        "is_split": True,
                        "split_part": part_idx,
                    }
                )
        else:
            entries.append(
                {
                    "line": line,
                    "speaker": speaker,
                    "start_time_ms": start_ms,
                    "end_time_ms": end_ms,
                    "id": sid,
                    "orig_index": idx,
                    "is_split": False,
                    "split_part": 0,
                }
            )

    if not entries:
        return []

    chunks: list[MeetingChunk] = []
    current: list[dict[str, Any]] = []
    current_len = 0

    for entry in entries:
        entry_len = len(entry["line"])
        added_len = entry_len if not current else entry_len + 1

        if current and current_len + added_len > max_chars:
            extra = {"is_split": True} if any(e["is_split"] for e in current) else None
            chunks.append(_build_chunk(len(chunks), meeting_id, current, extra))

            # Build trailing overlap buffer from the end of the previous chunk.
            overlap_buf: list[dict[str, Any]] = []
            overlap_len = 0
            if safe_overlap > 0 and not entry["is_split"]:
                for prev in reversed(current):
                    prev_len = len(prev["line"]) + (1 if overlap_buf else 0)
                    if overlap_buf and overlap_len + prev_len > safe_overlap:
                        break
                    if prev_len > safe_overlap and overlap_buf:
                        break
                    if len(prev["line"]) + 1 + entry_len > max_chars:
                        break
                    overlap_buf.insert(0, prev)
                    overlap_len += prev_len

            current = overlap_buf
            current_len = sum(len(e["line"]) for e in current) + max(0, len(current) - 1)

        if current:
            current_len += 1 + entry_len
        else:
            current_len = entry_len
        current.append(entry)

    if current:
        extra = {"is_split": True} if any(e["is_split"] for e in current) else None
        chunks.append(_build_chunk(len(chunks), meeting_id, current, extra))

    return chunks
