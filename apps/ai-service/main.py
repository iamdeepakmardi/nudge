import asyncio
from contextlib import asynccontextmanager
import time
from fastapi import FastAPI, HTTPException, Request, Response
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest
import sentry_sdk
from app.analyzer import answer_meeting_question, compute_participants, fallback_analyze
from app.config import settings
from app.events import nats_subscriber_loop
from app.pipeline import handle_meeting_failure, process_meeting
from app.schemas import AnalyzeRequest, MeetingAnalysis, QARequest, QAResponse

__all__ = ["app", "compute_participants", "fallback_analyze", "process_meeting"]

if settings.SENTRY_DSN:
    sentry_sdk.init(
        dsn=settings.SENTRY_DSN,
        environment=settings.SENTRY_ENVIRONMENT,
        traces_sample_rate=0.1,
    )
    sentry_sdk.set_tag("service", "ai-service")

HTTP_REQUEST_DURATION = Histogram(
    "http_request_duration_seconds",
    "Duration of HTTP requests in seconds",
    ["service", "method", "path", "status"],
)
ERRORS_TOTAL = Counter(
    "nudge_errors_total",
    "Total captured errors by service and type",
    ["service", "type"],
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(nats_subscriber_loop(process_meeting, handle_meeting_failure))
    yield
    task.cancel()


app = FastAPI(title="Nudge AI Pipeline Service", lifespan=lifespan)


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
    return {"status": "ok", "service": "ai-service", "model": settings.GROQ_MODEL}


@app.get("/metrics")
async def metrics():
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)


@app.post("/analyze", response_model=MeetingAnalysis)
async def analyze_meeting(req: AnalyzeRequest):
    try:
        result = await process_meeting(req.meeting_id, req.transcript, req.segments)
        return MeetingAnalysis(**result["analysis"])
    except Exception as exc:
        ERRORS_TOTAL.labels(service="ai-service", type=type(exc).__name__).inc()
        if settings.SENTRY_DSN:
            sentry_sdk.capture_exception(exc)
        await handle_meeting_failure(req.meeting_id, str(exc))
        raise HTTPException(status_code=500, detail="AI analysis failed") from exc


@app.post("/qa", response_model=QAResponse)
async def qa_meeting(req: QARequest):
    try:
        segments = [s.model_dump() for s in req.segments]
        return await asyncio.to_thread(answer_meeting_question, req.question, segments)
    except Exception as exc:
        ERRORS_TOTAL.labels(service="ai-service", type=type(exc).__name__).inc()
        if settings.SENTRY_DSN:
            sentry_sdk.capture_exception(exc)
        raise HTTPException(status_code=500, detail="Meeting Q&A failed") from exc
