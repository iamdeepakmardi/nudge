# 🎙️ Motivecho — AI Meeting Intelligence Platform

> **Full-stack, event-driven AI meeting intelligence SaaS modeled after Fireflies.ai and Otter.ai.**  
> A distributed platform where bots join Zoom and Google Meet calls, stream audio in real-time, generate live transcripts via Deepgram, and extract structured action items and executive summaries using an LLM pipeline.

---

## 🏗️ Architecture Overview

Motivecho is designed as an event-driven microservices architecture communicating via **NATS Event Streaming** and **Bull/Redis Async Job Queues**.

```mermaid
flowchart TD
    subgraph Client["Client Layer"]
        WEB["Next.js 16 Dashboard\nShadcn UI · Tailwind CSS\nTanStack Query · React Context"]
        CALPLUGIN["Google Calendar OAuth2 (PKCE)"]
    end

    subgraph Gateway["API Gateway (Node.js + Express)"]
        GW["Express Gateway\nJWT Auth · Rate Limiting · Request Routing"]
    end

    subgraph Services["Microservices"]
        BOT["Bot Service (Node.js + TypeScript)\nRecall.ai Meeting Bot Integration"]
        STREAM["Streaming Gateway (Node.js + WebSocket)\nReal-time Transcript Push"]
        TRANSCRIBE["Transcription Service (Python + FastAPI)\nDeepgram WebSocket Streaming"]
        AI["AI Pipeline (Python + FastAPI)\nGroq LLM Summaries, Action Items & Decisions"]
        NOTIF["Notification Service (Node.js)\nResend Emails & Slack Webhooks"]
        BILLING["Billing Service (Go + Dodo Payments)\nIdempotent Webhooks & Invoicing"]
        INTEGRATION["Integration Service (Node.js)\nNotion · HubSpot · Slack Sync"]
    end

    subgraph Queues["Async Message Bus"]
        NATS["NATS Event Bus"]
        BULL["BullMQ + Redis Job Queues"]
    end

    subgraph Data["Data & Persistence"]
        PG[(PostgreSQL - Supabase / Prisma)]
        MONGO[(MongoDB - Speaker Transcripts)]
        REDIS[(Redis - Cache & Queues)]
        S3[(S3 / Floci Local S3 - Audio Blobs)]
    end

    CALPLUGIN -->|OAuth2| GW
    WEB -->|REST + SSE| GW
    WEB <-->|WebSocket| STREAM
    GW --> BOT & TRANSCRIBE & AI & NOTIF & BILLING & INTEGRATION
    GW -->|meeting.started| NATS
    NATS --> BOT
    TRANSCRIBE -->|transcript.chunk & transcript.complete| NATS
    NATS --> AI & STREAM
    AI -->|ai.complete / ai.failed| NATS
    NATS --> NOTIF & INTEGRATION & STREAM
    AI --> BULL
    BULL --> REDIS
    BOT & AI --> S3
    TRANSCRIBE --> MONGO
    AI & GW --> PG
    STREAM --> REDIS
```

---

## ⚡ Key Capabilities

- **🤖 Automated Meeting Bot:** Joins Zoom and Google Meet calls via calendar integration and streams multi-channel audio.
- **🎙️ Real-Time Live Streaming:** Words appear on the Next.js client with sub-second latency via WebSocket streams.
- **🧠 Automated Intelligence Pipeline:** LangGraph-orchestrated analysis & Q&A workflows (`apps/ai-service/app/graph.py`) with Groq LLM extraction, action-item grounding verification, conditional retry, LangChain prompt/retriever/structured-output wrappers (`lc_components.py`), and Prometheus latency/token/guardrail metrics.
- **🔍 Hybrid Search & RAG:** Combines PostgreSQL GIN full-text search, BM25, character n-gram cosine similarity, and `pgvector` dense embeddings (`MeetingEmbedding` with HNSW cosine index) fused via Reciprocal Rank Fusion (RRF) and optional reranking.
- **💳 Idempotent Billing Service:** Built with Go and Dodo Payments webhooks for multi-tier subscription handling.
- **📊 Observability:** Structured logging with Pino and metric instrumentation via Prometheus & Grafana.

---

## 🛠️ Tech Stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, Shadcn/ui, TanStack Query
- **Backend & Microservices:** Node.js, Express, Go, Python (FastAPI)
- **Event Streaming & Queues:** NATS, BullMQ, Redis
- **Databases & Storage:** PostgreSQL (Supabase, Prisma ORM, GIN FTS, `pgvector` HNSW), MongoDB, Redis, S3 / Floci (local S3 emulator)
- **AI & Speech-to-Text:** Deepgram Nova-2 STT, Groq (`openai/gpt-oss-20b` via OpenAI-compatible API), LangChain & LangGraph (with offline fallbacks when packages are not installed), pluggable OpenAI-compatible embeddings (`LocalHashEmbedder` offline fallback)
- **Infra & DevOps:** Docker, Docker Compose, GitHub Actions

---

## 🚀 Getting Started

### 1. Prerequisites
- [pnpm](https://pnpm.io/) 12+
- Docker & Docker Compose
- Node.js 22+

### 2. Installation
```bash
git clone https://github.com/iamdeepakmardi/motivecho.git
cd motivecho
pnpm install
```

### 3. Environment Setup
```bash
cp .env.example .env
```
Populate `DATABASE_URL` and `DIRECT_URL` (external PostgreSQL / Supabase) plus your provider keys (`DEEPGRAM_API_KEY`, `GROQ_API_KEY`, `RECALL_API_KEY`) before starting the stack.

For `pgvector` + hybrid RAG + LangGraph configuration, set (see `.env.example`):
- `EMBEDDING_API_KEY` (optional; falls back to deterministic `LocalHashEmbedder` when unset)
- `EMBEDDING_BASE_URL` (optional OpenAI-compatible embeddings endpoint)
- `EMBEDDING_MODEL` (default `text-embedding-3-small`) and `EMBEDDING_DIM` (default `1536`, matching `vector(1536)`)
- `USE_PGVECTOR` (`true`/`false`, default `true`) and `USE_LANGGRAPH` (`true`/`false`, default `true`)

To enable `pgvector` in PostgreSQL / Supabase, apply `packages/db/prisma/migrations/20261225000000_pgvector_embeddings/migration.sql` (via `pnpm --filter @motivecho/db migrate:deploy` or by running `packages/db/prisma/sql/pgvector_embeddings.sql`). Install `apps/ai-service/requirements.txt` to enable native `langchain-*` and `langgraph` execution.

### 4. Run Services with Docker
```bash
docker compose up --build
```

---

## 🧪 Testing

Each service has its own dedicated test directory:
- **Node.js / TypeScript**: `<service>/test/*.test.mjs` (`node --test`)
- **Python**: `apps/ai-service/tests/test_*.py` and `apps/transcription-service/tests/test_*.py` (`unittest`)
- **Go**: `apps/billing-service/*_test.go` (`go test ./...`)

Run the full test suite from the repo root:
```bash
pnpm build       # Compile TypeScript packages & services
pnpm test        # Run all Node.js/TypeScript service tests
pnpm test:python # Run Python tests (ai-service & transcription-service)
pnpm test:all    # Run both Node.js and Python test suites
```

---

## ⚖️ License
MIT
