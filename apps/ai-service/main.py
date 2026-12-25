from __future__ import annotations

import asyncio
import hmac
import logging
import os
import time
from contextlib import asynccontextmanager
from typing import Optional

from app.analyzer import (
    answer_meeting_question,
    compute_participants,
    fallback_analyze,
    translate_meeting_content,
)
from app.config import settings
from app.events import nats_subscriber_loop
from app.graph import run_qa_graph
from app.pipeline import handle_meeting_failure, process_meeting
from app.schemas import (
    AnalyzeRequest,
    MeetingAnalysis,
    QARequest,
    QAResponse,
    TranslateRequest,
    TranslateResponse,
    VerifyActionsRequest,
)
from app.verifier import (
    ExistingActionItem,
    VerificationResult,
    verify_and_deduplicate_actions,
)
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest

logger = logging.getLogger("ai-service")
__all__ = ["app", "compute_participants", "fallback_analyze", "process_meeting"]

HTTP_REQUEST_DURATION = Histogram(
    "http_request_duration_seconds",
    "Duration of HTTP requests in seconds",
    ["service", "method", "path", "status"],
)
ERRORS_TOTAL = Counter(
    "motivecho_errors_total",
    "Total captured errors by service and type",
    ["service", "type"],
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(nats_subscriber_loop(process_meeting, handle_meeting_failure))
    yield
    task.cancel()


app = FastAPI(title="Motivecho AI Pipeline Service", lifespan=lifespan)


@app.middleware("http")
async def prometheus_middleware(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    elapsed = time.perf_counter() - start
    HTTP_REQUEST_DURATION.labels(
        service="ai-service",
        method=request.method,
        path=request.url.path,
        status=str(response.status_code),
    ).observe(elapsed)
    return response


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "service": "ai-service",
        "model": settings.GROQ_MODEL,
        "features": {
            "pgvector": getattr(settings, "USE_PGVECTOR", True),
            "langgraph": getattr(settings, "USE_LANGGRAPH", True),
        },
    }


@app.get("/metrics")
async def metrics():
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)


def verify_service_token(x_service_token: Optional[str] = Header(default=None)) -> None:  # noqa: UP045
    secret = settings.INTERNAL_SERVICE_SECRET
    if not secret:
        env_name = os.getenv("NODE_ENV", os.getenv("APP_ENV", "development")).lower()
        if env_name == "production":
            raise HTTPException(status_code=503, detail="Internal service auth misconfigured")
        return
    if not x_service_token or not hmac.compare_digest(x_service_token, secret):
        raise HTTPException(status_code=401, detail="Unauthorized internal request")


@app.post("/analyze", response_model=MeetingAnalysis, dependencies=[Depends(verify_service_token)])
async def analyze_meeting(req: AnalyzeRequest):
    try:
        result = await process_meeting(
            req.meeting_id,
            req.transcript,
            req.segments,
            output_language=req.output_language,
            template_prompt=req.template_prompt,
            topic_trackers=[t.model_dump() for t in (req.topic_trackers or [])],
        )
        return MeetingAnalysis(**result["analysis"])
    except Exception as exc:
        ERRORS_TOTAL.labels(service="ai-service", type=type(exc).__name__).inc()
        try:
            await handle_meeting_failure(req.meeting_id, str(exc))
        except Exception as failure_exc:
            logger.warning(
                "Failed marking meeting %s as failed: %s", req.meeting_id, failure_exc
            )
        raise HTTPException(status_code=500, detail="AI analysis failed") from exc


@app.post("/qa", response_model=QAResponse, dependencies=[Depends(verify_service_token)])
async def qa_meeting(req: QARequest):
    try:
        segments = [s.model_dump() for s in req.segments]
        if getattr(settings, "USE_LANGGRAPH", True):
            return await asyncio.to_thread(
                run_qa_graph,
                req.meeting_id,
                req.question,
                segments,
                qa_fn=answer_meeting_question,
            )
        return await asyncio.to_thread(answer_meeting_question, req.question, segments)
    except Exception as exc:
        ERRORS_TOTAL.labels(service="ai-service", type=type(exc).__name__).inc()
        raise HTTPException(status_code=500, detail="Meeting Q&A failed") from exc


@app.post("/translate", response_model=TranslateResponse, dependencies=[Depends(verify_service_token)])
async def translate_meeting(req: TranslateRequest):
    try:
        return await asyncio.to_thread(
            translate_meeting_content,
            req.target_language,
            req.summary,
            req.decisions,
            [a.model_dump() for a in req.action_items],
            [s.model_dump() for s in req.segments],
        )
    except Exception as exc:
        ERRORS_TOTAL.labels(service="ai-service", type=type(exc).__name__).inc()
        raise HTTPException(status_code=500, detail="Meeting translation failed") from exc


@app.post("/verify-actions", response_model=VerificationResult, dependencies=[Depends(verify_service_token)])
async def verify_actions(req: VerifyActionsRequest):
    try:
        existing = [
            ExistingActionItem(**item)
            for item in req.existing_action_items
            if isinstance(item, dict) and item.get("task")
        ]
        return await asyncio.to_thread(
            verify_and_deduplicate_actions,
            req.action_items,
            req.transcript,
            req.segments,
            existing,
            min_grounding=req.min_grounding,
            dup_threshold=req.dup_threshold,
        )
    except Exception as exc:
        ERRORS_TOTAL.labels(service="ai-service", type=type(exc).__name__).inc()
        raise HTTPException(status_code=500, detail="Action verification failed") from exc
