from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field


class ActionItemOut(BaseModel):
    owner: str
    task: str
    deadline: str


class ChapterOut(BaseModel):
    title: str
    summary: str
    startTimeMs: int = 0
    endTimeMs: int = 0


class TopicTrackerIn(BaseModel):
    id: str
    name: str
    color: str = "#f97316"
    keywords: list[str] = Field(default_factory=list)


class MeetingAnalysis(BaseModel):
    summary: list[str]
    decisions: list[str] = Field(default_factory=list)
    action_items: list[ActionItemOut] = Field(default_factory=list)
    chapters: list[ChapterOut] = Field(default_factory=list)
    sentiment_score: float = Field(default=0.25, ge=-1.0, le=1.0)
    sentiment_label: str = "positive"


class AnalyzeRequest(BaseModel):
    meeting_id: str
    transcript: str
    segments: Optional[list[dict[str, Any]]] = None  # noqa: UP045
    output_language: Optional[str] = None  # noqa: UP045
    template_prompt: Optional[str] = None  # noqa: UP045
    topic_trackers: Optional[list[TopicTrackerIn]] = None  # noqa: UP045


class QASegmentIn(BaseModel):
    id: Optional[str] = None  # noqa: UP045
    speaker: str = "Speaker"
    text: str
    startTimeMs: int = 0


class QARequest(BaseModel):
    meeting_id: str
    question: str
    segments: list[QASegmentIn]


class QACitation(BaseModel):
    speaker: str
    text: str
    startTimeMs: int = 0


class QAResponse(BaseModel):
    answer: str
    citations: list[QACitation]


class TranslateSegmentIn(BaseModel):
    id: Optional[str] = None  # noqa: UP045
    speaker: str = "Speaker"
    text: str
    startTimeMs: int = 0


class TranslateRequest(BaseModel):
    meeting_id: str
    target_language: str
    summary: list[str] = Field(default_factory=list)
    decisions: list[str] = Field(default_factory=list)
    action_items: list[ActionItemOut] = Field(default_factory=list)
    segments: list[TranslateSegmentIn] = Field(default_factory=list)


class TranslateResponse(BaseModel):
    target_language: str
    summary: list[str]
    decisions: list[str]
    action_items: list[ActionItemOut]
    segments: list[TranslateSegmentIn]


class VerifyActionsRequest(BaseModel):
    transcript: str
    segments: Optional[list[dict[str, Any]]] = None  # noqa: UP045
    action_items: list[ActionItemOut]
    existing_action_items: list[dict[str, Any]] = Field(default_factory=list)
    min_grounding: float = Field(default=0.25, ge=0.0, le=1.0)
    dup_threshold: float = Field(default=0.60, ge=0.0, le=1.0)
