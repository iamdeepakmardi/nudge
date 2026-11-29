from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env.local", extra="ignore")
    PORT: int = 5002
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-20b"
    NATS_URL: str = "nats://localhost:4222"
    DATABASE_URL: str = ""
    SENTRY_DSN: str = ""
    SENTRY_ENVIRONMENT: str = "development"


settings = Settings()
