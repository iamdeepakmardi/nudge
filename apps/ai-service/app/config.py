from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env.local", extra="ignore")
    PORT: int = 5002
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-20b"
    NATS_URL: str = "nats://localhost:4222"
    DATABASE_URL: str = ""
    INTERNAL_SERVICE_SECRET: str = ""
    EMBEDDING_API_KEY: str = ""
    EMBEDDING_BASE_URL: str = ""
    EMBEDDING_MODEL: str = "text-embedding-3-small"
    EMBEDDING_DIM: int = 1536
    USE_PGVECTOR: bool = True
    USE_LANGGRAPH: bool = True


settings = Settings()
