from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class ActionItemOut(BaseModel):
    owner: str
    task: str
    deadline: str


class MeetingAnalysis(BaseModel):
    summary: List[str]
    decisions: List[str]
    action_items: List[ActionItemOut]
    sentiment_score: float = Field(default=0.25, ge=-1.0, le=1.0)
    sentiment_label: str = "positive"


class AnalyzeRequest(BaseModel):
    meeting_id: str
    transcript: str
    segments: Optional[List[Dict[str, Any]]] = None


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
