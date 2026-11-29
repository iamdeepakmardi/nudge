# 🎙️ Nudge — AI Meeting Intelligence Platform

> **Full-stack, event-driven AI meeting intelligence SaaS modeled after Fireflies.ai and Otter.ai.**  
> A distributed platform where bots join Zoom and Google Meet calls, stream audio in real-time, generate live transcripts via Deepgram, and extract structured action items and executive summaries using an LLM pipeline.

---

## 🏗️ Architecture Overview

Nudge is designed as an event-driven microservices architecture communicating via **NATS Event Streaming** and **Bull/Redis Async Job Queues**.

```mermaid
flowchart TD
    subgraph Client["Client Layer"]
        WEB["Next.js 15 Dashboard\nShadcn UI · Tailwind CSS · Redux\nTanStack Query"]
        CALPLUGIN["Google Calendar OAuth2"]
    end

    subgraph Gateway["API Gateway (Node.js + Express)"]
        GW["Express Gateway\nJWT Auth · Rate Limiting · Request Routing"]
    end

    subgraph Services["Microservices"]
        BOT["Bot Service (Node.js + TypeScript)\nRecall.ai Meeting Bot Integration"]
        STREAM["Streaming Gateway (Node.js + WebSocket)\nReal-time Transcript Push"]
        TRANSCRIBE["Transcription Service (Python + FastAPI)\nDeepgram WebSocket Streaming"]
        AI["AI Pipeline (Python + FastAPI)\nLLM Summaries, Action Items & Decisions"]
        NOTIF["Notification Service (Node.js)\nSendGrid Emails & Slack Webhooks"]
        BILLING["Billing Service (Go + Stripe)\nIdempotent Webhooks & Invoicing"]
        INTEGRATION["Integration Service (Node.js)\nNotion · HubSpot · Slack Sync"]
    end

    subgraph Queues["Async Message Bus"]
        NATS["NATS Streaming Event Bus"]
        BULL["Bull + Redis Job Queues"]
    end

    subgraph Data["Data & Persistence"]
        PG[(PostgreSQL - Neon / Prisma)]
        MONGO[(MongoDB - Speaker Transcripts)]
        REDIS[(Redis - Cache & Sessions)]
        S3[(AWS S3 - Audio Blobs)]
    end

    CALPLUGIN -->|OAuth2| GW
    WEB -->|REST + SSE| GW
    WEB <-->|WebSocket| STREAM
    GW --> BOT & TRANSCRIBE & AI & NOTIF & BILLING & INTEGRATION
    BOT -->|meeting.started| NATS
    NATS --> TRANSCRIBE & NOTIF
    TRANSCRIBE -->|transcript.chunk| NATS
    NATS --> AI & STREAM
    AI -->|ai.complete| NATS
    NATS --> NOTIF & INTEGRATION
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
- **🧠 Automated Intelligence Pipeline:** LLM extraction for executive summaries, prioritized action items, decisions, and sentiment scores.
- **🔍 Full-Text Transcript Search:** GIN-indexed PostgreSQL search enabling keyword lookups across historical call logs.
- **💳 Idempotent Billing Service:** Built with Go and Stripe webhooks for multi-tier subscription handling.
- **📊 Observability:** Distributed error logging with Sentry and metric instrumentation via Prometheus & Grafana.

---

## 🛠️ Tech Stack

- **Frontend:** Next.js (App Router), React 19, TypeScript, Tailwind CSS, Shadcn/ui, Redux Toolkit, TanStack Query
- **Backend & Microservices:** Node.js, Express, Go, Python (FastAPI)
- **Event Streaming & Queues:** NATS Streaming, BullMQ, Redis
- **Databases:** PostgreSQL (Neon, Prisma ORM), MongoDB, Redis
- **AI & Speech-to-Text:** Deepgram Nova-2 STT, Anthropic Claude / OpenAI LLMs
- **Infra & DevOps:** Docker, Docker Compose, AWS (S3, EC2), Cloudflare Workers, GitHub Actions

---

## 🚀 Getting Started

### 1. Prerequisites
- [pnpm](https://pnpm.io/) 9+
- Docker & Docker Compose
- Node.js 20+

### 2. Installation
```bash
git clone https://github.com/iamdeepakmardi/nudge.git
cd nudge
pnpm install
```

### 3. Environment Setup
```bash
cp .env.example .env
```

### 4. Run Services with Docker
```bash
docker-compose up --build
```

---

## ⚖️ License
MIT
