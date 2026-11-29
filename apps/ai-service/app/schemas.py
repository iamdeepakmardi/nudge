from typing import Any, Dict, List, Optional
from pydantic import BaseModel


class ActionItemOut(BaseModel):
    owner: str
    task: str
    deadline: str


class MeetingAnalysis(BaseModel):
    summary: List[str]
    decisions: List[str]
    action_items: List[ActionItemOut]
    sentiment_score: float = 0.25
    sentiment_label: str = "positive"


class AnalyzeRequest(BaseModel):
    meeting_id: str
    transcript: str
    segments: Optional[List[Dict[str, Any]]] = None
