from typing import Any, Dict, List, Optional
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
    keywords: List[str] = Field(default_factory=list)


class MeetingAnalysis(BaseModel):
    summary: List[str]
    decisions: List[str]
    action_items: List[ActionItemOut]
    chapters: List[ChapterOut] = Field(default_factory=list)
    sentiment_score: float = Field(default=0.25, ge=-1.0, le=1.0)
    sentiment_label: str = "positive"


class AnalyzeRequest(BaseModel):
    meeting_id: str
    transcript: str
    segments: Optional[List[Dict[str, Any]]] = None
    output_language: Optional[str] = None
    template_prompt: Optional[str] = None
    topic_trackers: Optional[List[TopicTrackerIn]] = None


class QASegmentIn(BaseModel):
    id: Optional[str] = None
    speaker: str = "Speaker"
    text: str
    startTimeMs: int = 0


class QARequest(BaseModel):
    meeting_id: str
    question: str
    segments: List[QASegmentIn]


class QACitation(BaseModel):
    speaker: str
    text: str
    startTimeMs: int = 0


class QAResponse(BaseModel):
    answer: str
    citations: List[QACitation]


class TranslateSegmentIn(BaseModel):
    id: Optional[str] = None
    speaker: str = "Speaker"
    text: str
    startTimeMs: int = 0


class TranslateRequest(BaseModel):
    meeting_id: str
    target_language: str
    summary: List[str] = Field(default_factory=list)
    decisions: List[str] = Field(default_factory=list)
    action_items: List[ActionItemOut] = Field(default_factory=list)
    segments: List[TranslateSegmentIn] = Field(default_factory=list)


class TranslateResponse(BaseModel):
    target_language: str
    summary: List[str]
    decisions: List[str]
    action_items: List[ActionItemOut]
    segments: List[TranslateSegmentIn]
