import logging
from typing import Any

from deepgram import DeepgramClient
from motor.motor_asyncio import AsyncIOMotorClient
from prometheus_client import Counter, Histogram
from pydantic_settings import BaseSettings, SettingsConfigDict
import sentry_sdk

logger = logging.getLogger("transcription-service")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env.local", extra="ignore")
    PORT: int = 5001
    JWT_SECRET: str = ""
    DEEPGRAM_API_KEY: str = ""
    GROQ_API_KEY: str = ""
    GROQ_WHISPER_MODEL: str = "whisper-large-v3-turbo"
    GROQ_WHISPER_LANGUAGE: str = "en"
    NATS_URL: str = "nats://localhost:4222"
    MONGO_URL: str = "mongodb://localhost:27017"
    MONGO_DB: str = "nudge"
    DATABASE_URL: str = ""
    AWS_ENDPOINT_URL: str = "http://localhost:4566"
    AWS_ACCESS_KEY_ID: str = "test"
    AWS_SECRET_ACCESS_KEY: str = "test"
    AWS_DEFAULT_REGION: str = "us-east-1"
    S3_RECORDINGS_BUCKET: str = "nudge-recordings"
    SENTRY_DSN: str = ""
    SENTRY_ENVIRONMENT: str = "development"


settings = Settings()
if settings.SENTRY_DSN:
    sentry_sdk.init(
        dsn=settings.SENTRY_DSN,
        environment=settings.SENTRY_ENVIRONMENT,
        traces_sample_rate=0.1,
    )
    sentry_sdk.set_tag("service", "transcription-service")

HTTP_REQUEST_DURATION = Histogram(
    "http_request_duration_seconds",
    "Duration of HTTP requests in seconds",
    ["service", "method", "path", "status"],
)
PERSISTENCE_ERRORS_TOTAL = Counter(
    "nudge_errors_total",
    "Total captured errors by service and type",
    ["service", "type"],
)


def capture_backend_error(err_type: str, exc: Exception, **context: Any) -> None:
    PERSISTENCE_ERRORS_TOTAL.labels(service="transcription-service", type=err_type).inc()
    logger.warning("transcription-service error [%s] %s: %s", err_type, context, exc)
    if settings.SENTRY_DSN:
        with sentry_sdk.push_scope() as scope:
            for key, value in context.items():
                scope.set_extra(key, value)
            sentry_sdk.capture_exception(exc)


has_real_deepgram = bool(
    settings.DEEPGRAM_API_KEY and settings.DEEPGRAM_API_KEY != "dev-placeholder"
)
has_real_groq = bool(settings.GROQ_API_KEY)
dg_client = DeepgramClient(api_key=settings.DEEPGRAM_API_KEY) if has_real_deepgram else None
mongo_client = AsyncIOMotorClient(settings.MONGO_URL)
db = mongo_client[settings.MONGO_DB]
