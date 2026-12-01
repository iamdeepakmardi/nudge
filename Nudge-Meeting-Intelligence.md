# 🎙️ Nudge — AI Meeting Intelligence SaaS
### *Modeled after Fireflies.ai ($14M raised, 500k users) · Fathom · Otter.ai*

> [!IMPORTANT]
> **One app. Every skill on your resume. 14 learning phases.**
> Say `start Phase N` at any time — I'll teach the concept first, then we build it together. always use pnpm to initalise dont make manually

---

see [NudgeAI-Meeting-Intelligence.md](file;file:///Users/deepakmardi/dev/nudge/NudgeAI-Meeting-Intelligence.md) the goal is to teach me all the technologies and make me interview ready while documenting and while building this  

## The Pitch (for your resume & interviews)

> *"Built Nudge — a full-stack AI meeting intelligence SaaS where a bot joins Zoom/Google Meet calls, streams audio in real-time, transcribes speech with Deepgram, and runs an LLM pipeline to extract summaries, action items, and decisions. Engineered across 8 microservices: a Go billing service, Python AI pipeline & transcription services, Node.js event bus, real-time WebSocket gateway, and a Next.js dashboard — running in Docker Compose with Floci S3, Supabase Postgres, MongoDB, Redis, NATS, and Prometheus + Grafana observability."*

---

## What Nudge Does

| Feature | Description |
|---|---|
| 🤖 **Meeting Bot** | Auto-joins Zoom/Google Meet via calendar integration |
| 🎙️ **Live Transcription** | Real-time WebSocket stream from Deepgram, words appear as spoken |
| 🧠 **AI Summary** | LLM extracts summary, action items, decisions, key questions |
| 🔍 **Transcript Search** | Full-text search across all past meetings (GIN index on Postgres) |
| 📤 **Integrations** | Push summaries to Slack, Notion, HubSpot via webhooks |
| 📧 **Email Digest** | Auto-email meeting notes to all participants (Resend) |
| 💳 **Billing** | Dodo Payments subscriptions — Free (3 meetings/mo), Pro ($29/mo), Team ($99/mo) |
| 📊 **Analytics** | Speaking time per person, topic frequency, sentiment trend |

---

## Full System Architecture

```mermaid
flowchart TD
    subgraph Client["Client Layer"]
        WEB["Next.js 16 Dashboard\nShadcn · Tailwind · TanStack Query\nReact Context"]
        CALPLUGIN["Google Calendar\nOAuth2 PKCE"]
    end

    subgraph Gateway["API Gateway (Node.js + Express)"]
        GW["Express Gateway\nJWT Auth · Rate Limiting\nRequest Routing"]
    end

    subgraph Services["Microservices"]
        BOT["Bot Service\n(Node.js + TypeScript)\nJoins calls via Recall.ai API"]
        STREAM["Streaming Gateway\n(Node.js + WebSocket)\nReal-time transcript push to browser"]
        TRANSCRIBE["Transcription Service\n(Python + FastAPI)\nDeepgram WebSocket streaming"]
        AI["AI Pipeline Service\n(Python + FastAPI)\nGroq LLM: summary, actions, Q&A"]
        NOTIF["Notification Service\n(Node.js + Resend)\nEmail digests + Slack webhooks"]
        BILLING["Billing Service\n(Go + Dodo Payments)\nWebhooks + idempotency"]
        INTEGRATION["Integration Service\n(Node.js)\nNotion · HubSpot · Slack push"]
    end

    subgraph Queues["Async Layer"]
        NATS["NATS\nEvent Bus"]
        BULL["BullMQ + Redis\nJob Queues"]
    end

    subgraph Data["Data Layer"]
        PG["PostgreSQL — Supabase\nUsers · Meetings · Billing\nPrisma ORM"]
        MONGO["MongoDB\nTranscript blobs\nSpeaker segments"]
        REDIS["Redis\nCache · Queue backend"]
    end

    subgraph Infra["Cloud & Local Infra"]
        S3["S3 / Floci (Local S3)\nAudio recordings\nTranscript exports"]
        DOCKER["Docker Compose\nAll services + Floci UI"]
    end

    subgraph Observability["Observability"]
        SENTRY["Sentry\nError tracking\nAll services"]
        PROM["Prometheus + Grafana\nLatency · Errors · Webhooks"]
    end

    subgraph CI["CI/CD"]
        GHA["GitHub Actions\nLint → Build"]
    end

    CALPLUGIN -->|OAuth2 PKCE| GW
    WEB -->|REST| GW
    WEB <-->|WebSocket| STREAM
    GW --> BOT & TRANSCRIBE & AI & NOTIF & BILLING & INTEGRATION
    BOT -->|meeting.started| NATS
    NATS --> TRANSCRIBE & NOTIF
    TRANSCRIBE -->|transcript.chunk| NATS
    NATS --> AI & STREAM
    AI -->|ai.complete| NATS
    NATS --> NOTIF & INTEGRATION
    GW --> BULL
    BULL --> REDIS
    BOT & TRANSCRIBE & GW --> S3
    TRANSCRIBE --> MONGO
    AI & GW & BILLING --> PG
    Services --> SENTRY & PROM
```

---

## Skill Coverage — Nothing Left Out

| Your Resume Skill | Phase | What You Build With It |
|---|---|---|
| TypeScript | 1 | Shared types, Zod schemas, monorepo setup |
| JavaScript | 1, 4 | Config scripts, gateway middleware |
| SQL | 3 | Schema design, migrations, indexed queries |
| HTML/CSS | 2 | Tailwind layouts, responsive meeting page |
| React | 2 | Meeting dashboard, live transcript component |
| Next.js | 2, 11 | App router, server components, auth pages |
| Redux Toolkit | 2 | Global meeting state, participant list slice |
| Tailwind CSS | 2 | Full dashboard UI |
| Radix UI / Shadcn | 2 | Dialog, Tooltip, Select, Command palette |
| Node.js | 4, 5, 8, 10 | Gateway, bot service, notification, integration |
| Express | 4 | API gateway with middleware chain |
| REST APIs | 3, 4 | Meeting CRUD, user settings, integrations |
| **Streaming APIs** | **5** | **WebSocket gateway — live transcript to browser** |
| Webhooks | 7, 10 | Stripe billing events, Slack/Notion push |
| Microservices | 4, 5, 6, 7, 8 | 7 independent services |
| Async Queues | 9 | Bull queue for AI processing jobs |
| OAuth2 | 11 | Google Calendar login, auto-join meetings |
| PostgreSQL + Indexing | 3, 12 | GIN full-text search, query tuning, EXPLAIN |
| MongoDB | 6 | Transcript blob storage, speaker segments |
| Redis | 9 | Queue backend, session cache, rate limiting |
| Prisma / Drizzle | 3 | ORM, migrations, relations |
| Neon / Supabase | 3 | Serverless Postgres connection |
| AWS S3 | 13 | Audio upload, presigned URLs, transcript export |
| AWS EC2 | 13 | Self-hosted Python transcription + AI workers |
| Docker | 14 | Multi-service Compose, multi-stage Dockerfiles |
| Cloudflare Workers | 10 | Edge webhook receiver, transcript CDN |
| Vercel | 2 | Frontend deployment |
| Sentry | 15 | Error capture across all 7 services |
| Prometheus | 15 | Latency histograms, queue depth, LLM token cost |
| GitHub Actions | 16 | Full CI/CD pipeline |
| Go | 7 | Billing service, Stripe webhook handler |
| Python | 6, 8 | Deepgram streaming, LLM pipeline, NLP |

---

## Monorepo Structure

```
nudge/
├── apps/
│   ├── web/                     # Next.js 16 (Phase 2, 11)
│   ├── api-gateway/             # Express (Phase 4)
│   ├── bot-service/             # Node.js — joins calls (Phase 5)
│   ├── streaming-gateway/       # Node.js WebSocket (Phase 5)
│   ├── transcription-service/   # Python + Deepgram (Phase 6)
│   ├── ai-service/              # Python + Groq LLM pipeline (Phase 8)
│   ├── notification-service/    # Node.js + Resend (Phase 9)
│   ├── billing-service/         # Go + Dodo Payments (Phase 7)
│   └── integration-service/     # Node.js webhooks (Phase 10)
├── packages/
│   ├── db/                      # Prisma schema, migrations, RBAC helpers (Phase 3)
│   ├── observability/           # Shared Pino, Prometheus, Sentry helpers (Phase 15)
│   └── types/                   # Shared TypeScript types + Zod (Phase 1)
├── infra/
│   ├── docker-compose.yml       # Local NATS + Redis helper
│   ├── grafana/                 # Grafana datasource provisioning (Phase 15)
│   └── prometheus/              # Metrics scrape config (Phase 15)
├── docker-compose.yml           # Full multi-service stack + Floci S3 (Phase 14)
└── .github/
    └── workflows/               # CI (Phase 16)
```

---

## 16 Learning Phases

> Each phase = **concept explained → feature built → deployed**. No phase starts with code — it starts with understanding.

---

### ✅ Phase 1 — TypeScript + Monorepo Setup
**Concept you learn:**
- What TypeScript actually compiles to and why it catches bugs at build time
- Interfaces vs types vs Zod schemas — when to use each
- How a monorepo works (shared packages, `pnpm workspaces`, `tsconfig` paths)

**Feature you build:**
- `packages/types` — shared `Meeting`, `Transcript`, `User`, `NATSEvent` types
- `packages/ui` — Shadcn setup with your design tokens
- `pnpm` workspace config linking all apps

**Deliverable:** `pnpm build` compiles every app from one root. Zod schema validates a meeting payload end-to-end.

---

### ✅ Phase 2 — Next.js Frontend (React + Redux + Shadcn + Tailwind)
**Concept you learn:**
- Next.js App Router vs Pages Router — why App Router exists and what Server Components give you
- Redux Toolkit: when you need global state vs TanStack Query for server state
- Shadcn/ui: it's not an npm package — it's copy-paste components you own

**Feature you build:**
- `/dashboard` — meeting list, search bar, filters
- `/meeting/[id]` — transcript viewer, summary panel, action items list, speaker breakdown
- `/settings` — integrations page (Slack, Notion toggles)
- Responsive layout with Sidebar + Topbar

**Deliverable:** Deployed to Vercel. All UI with mock data, 90+ Lighthouse score.

---

### ✅ Phase 3 — PostgreSQL + Prisma + Neon (Core Data Layer)
**Concept you learn:**
- Relational schema design — when to normalize vs denormalize
- Prisma migrations vs Drizzle — differences in DX and performance
- Connection pooling with Neon (serverless Postgres) — why it matters
- Indexes: B-tree for exact/range, GIN for full-text, partial indexes

**Feature you build:**
- Schema: `users`, `workspaces`, `meetings`, `participants`, `action_items`, `integrations`, `subscriptions`
- Meeting CRUD API
- Full-text search on `meetings.title + ai_summary` using `@@fulltext` / GIN index
- Prisma migrations with seed data

**Deliverable:** REST API: search 10k meetings in <20ms. `EXPLAIN ANALYZE` shows index scan used.

---

### ✅ Phase 4 — Node.js API Gateway + Express + JWT
**Concept you learn:**
- Why an API gateway exists (single entry point, auth, rate limiting, routing)
- Middleware chain in Express — `req → auth → validate → handler → error`
- JWT anatomy: header + payload + signature. What "stateless auth" actually means
- Zod request validation at the boundary

**Feature you build:**
- `api-gateway` service routing to all downstream services
- JWT middleware: validates token, attaches `req.user`
- Rate limiting with `express-rate-limit` + Redis store
- Request logging with `pino`

**Deliverable:** Gateway running on port 4000. All routes require valid JWT. Rate limited to 100 req/min per IP.

---

### 🔴 Phase 5 — WebSockets + Real-Time Streaming *(The Hardest, Coolest Phase)*
**Concept you learn:**
- HTTP vs WebSocket — why HTTP can't do true push, how the WS handshake upgrades the connection
- Server-Sent Events (SSE) vs WebSockets — when to use each
- Backpressure — what happens when your client can't keep up with the stream
- How Deepgram's WebSocket API works: you stream audio bytes IN, transcript tokens come OUT

**Feature you build:**
- `bot-service`: hits Recall.ai API (or a Zoom webhook) to get audio stream from a live meeting
- `transcription-service` (Python): connects to Deepgram WebSocket, receives interim + final transcript chunks
- `streaming-gateway` (Node.js): receives transcript chunks via NATS, pushes to browser via WebSocket/SSE
- Frontend: live transcript component — words appear word-by-word as the meeting happens

**Deliverable:** Open a test meeting → words appear on your dashboard in real time, <500ms latency. 🤯

---

### ✅ Phase 6 — Python + FastAPI + Deepgram (Transcription Service)
**Concept you learn:**
- Python async/await with `asyncio` — why it matters for I/O-bound streaming
- FastAPI: fastest Python API framework, auto-generates OpenAPI docs
- Pydantic models — Python's equivalent of Zod
- Deepgram: speaker diarization (who said what), confidence scores, word timestamps

**Feature you build:**
- `transcription-service`: FastAPI app accepting audio upload or stream URL
- Deepgram WebSocket client streaming audio → receiving transcript chunks
- Speaker diarization: `[00:01:23] Deepak: "Let's discuss the architecture..."`
- Saves transcript segments to MongoDB in real time

**Deliverable:** Upload a 10-min test audio file → get back a fully timestamped, speaker-labelled transcript in MongoDB.

---

### ✅ Phase 7 — Go + Stripe Webhooks (Billing Service)
**Concept you learn:**
- Go basics: strong typing, goroutines, channels, `error` as a value (not exception)
- Why Go is used for high-throughput services (compiled, tiny binary, goroutines are cheap)
- Stripe webhook signature verification — how HMAC-SHA256 prevents replay attacks
- Idempotency: processing the same webhook twice must produce the same result

**Feature you build:**
- `billing-service` in Go: Stripe checkout session creation, subscription management
- Webhook handler: `customer.subscription.created`, `invoice.paid`, `invoice.payment_failed`
- Idempotency table in Postgres: `stripe_events(event_id, processed_at)`
- Usage limit enforcement: free tier capped at 3 meetings/month

**Deliverable:** Stripe test mode: pay → webhook fires → subscription record created → user gets Pro features. Duplicate webhook delivery handled safely.

---

### ✅ Phase 8 — Python AI Pipeline (LLM Summarization + NLP)
**Concept you learn:**
- LLM prompt engineering: system prompts, structured output with JSON mode
- Why you chunk long transcripts (context window limits)
- Retrieval-Augmented Generation (RAG) lite — searching relevant parts of a transcript before summarizing
- `langchain` vs raw API calls — when each makes sense

**Feature you build:**
- `ai-service`: FastAPI app consuming transcript from NATS
- Prompt chain:
  1. **Chunking**: split transcript into ~2000 token windows
  2. **Summary**: `"Summarize this meeting segment in 3 bullet points"`
  3. **Action items**: extract `{ owner, task, deadline }` as JSON
  4. **Decisions**: extract key decisions made
  5. **Q&A index**: embed transcript chunks into pgvector for future chat-with-your-meeting
- Writes results back to Postgres

**Deliverable:** Paste any YouTube interview transcript → within 30 seconds: structured summary, action items, decisions in your dashboard.

---

### ✅ Phase 9 — Redis + Bull Queues + NATS (Async Layer)
**Concept you learn:**
- Why async queues: decouple slow work (AI processing) from fast HTTP responses
- Bull queue patterns: `attempts`, `backoff`, `removeOnComplete`, dead-letter queues
- NATS subjects: pub/sub, queue groups (load balance across multiple workers)
- Redis data structures beyond cache: sorted sets for priority queues, streams

**Feature you build:**
- AI processing queue: meeting ends → `ai.process` job enqueued in Bull → worker picks it up
- NATS event bus wiring all services: `meeting.started`, `transcript.chunk`, `ai.complete`, `notification.send`
- Bull Board UI dashboard — see queued/active/failed jobs in real time
- Redis caching: meeting summaries cached for 1hr (avoid re-running LLM)

**Deliverable:** Simulate 20 concurrent meetings ending → all jobs processed without data loss. Failed jobs retry 3x with exponential backoff.

---

### ✅ Phase 10 — Cloudflare Workers + Integration Service (Webhooks Out)
**Concept you learn:**
- Cloudflare Workers runtime: V8 isolates, not Node.js — what this means for your code
- Webhook fan-out: how to reliably push to 3rd parties (Slack, Notion, HubSpot) with retries
- Cloudflare Queues: serverless queue at the edge (no Redis needed at the edge)

**Feature you build:**
- `Cloudflare Worker`: receives Stripe webhooks at the edge, validates signature, pushes to your billing service via internal API
- `integration-service` (Node.js): when `ai.complete` fires on NATS, pushes to:
  - **Slack**: formatted summary message with action items
  - **Notion**: creates a new page with full transcript + summary
  - **Email (SendGrid)**: sends meeting notes to all participants

**Deliverable:** Finish a test meeting → within 60 seconds: Slack message arrives, Notion page created, email in your inbox.

---

### ✅ Phase 11 — OAuth2 + NextAuth + Google Calendar
**Concept you learn:**
- OAuth2 PKCE flow step by step: redirect → code → token exchange — what each step prevents
- Google Calendar API: watching for new events, detecting Zoom/Meet links in calendar invites
- NextAuth.js session strategy: JWT vs database sessions
- RBAC: Owner, Admin, Member — middleware-based route protection

**Feature you build:**
- Google login with NextAuth (OAuth2 + PKCE)
- Google Calendar sync: on login, fetch upcoming meetings with video links
- Auto-join: 2 mins before a meeting, bot-service is triggered automatically
- Role-based workspace: invite team members, set permissions

**Deliverable:** Sign in with Google → see your calendar meetings → Nudge automatically joins your next Google Meet. Zero manual setup.

---

### ✅ Phase 12 — PostgreSQL Advanced (Indexing + Query Tuning)
**Concept you learn:**
- `EXPLAIN ANALYZE` output: Seq Scan vs Index Scan vs Bitmap Heap Scan — what each means
- GIN indexes for full-text search (`to_tsvector` + `to_tsquery`)
- Composite indexes: column order matters
- Slow query log, `pg_stat_statements`

**Feature you build:**
- Full-text search across all meetings: title + summary + transcript preview
- Analytics queries: speaking time per person (aggregation), topic frequency over time
- Optimize the 3 slowest queries using `EXPLAIN ANALYZE` — document before/after ms

**Deliverable:** Search 50k meetings in <20ms. Analytics dashboard loads in <100ms. All powered by indexes, documented with query plans.

---

### ✅ Phase 13 — AWS S3 + EC2 (Production Infra)
**Concept you learn:**
- S3: bucket policies, presigned URLs (upload without exposing your AWS keys), lifecycle rules
- EC2: instance types, security groups, IAM roles (never hardcode credentials)
- Nginx as reverse proxy: upstream blocks, SSL termination, WebSocket proxying (`proxy_pass` + `Upgrade` header)

**Feature you build:**
- S3: audio recording upload via presigned URL from browser → stored securely
- S3: transcript export as PDF/Markdown, downloadable via presigned URL
- EC2: deploy `transcription-service` and `ai-service` Python workers with PM2
- Nginx config: proxy all services, WebSocket upgrade for streaming gateway

**Deliverable:** Full production deploy on EC2. Audio recorded → uploaded to S3 → transcribed → AI processed → summary in dashboard. All behind Nginx + TLS.

---

### ✅ Phase 14 — Docker + Docker Compose
**Concept you learn:**
- Multi-stage builds: builder image vs runtime image — why your final image should be tiny
- Compose networking: services talk by service name, not `localhost`
- Health checks: Compose waits for Postgres to be ready before starting your API
- Volume mounts for hot-reload in development

**Feature you build:**
- `Dockerfile` for every service (Node.js, Python, Go)
- `docker-compose.yml`: all 7 services + Postgres + MongoDB + Redis + NATS in one file
- `.env.example` documenting every env var
- `make dev` → entire platform up in one command

**Deliverable:** Fresh clone → `docker compose up` → full platform running locally at `localhost:3000`.

---

### ✅ Phase 15 — Sentry + Prometheus (Observability)
**Concept you learn:**
- Error tracking vs logging: Sentry captures exceptions with full stack trace + context; logs are for structured events
- Prometheus data model: Counter (always goes up), Gauge (can go up/down), Histogram (latency buckets)
- RED method: Rate, Errors, Duration — the 3 metrics every service needs
- Grafana: querying PromQL, building dashboards

**Feature you build:**
- Sentry SDK in all 7 services (Node.js, Python, Go each have their own SDK)
- Prometheus metrics on every service:
  - `http_request_duration_seconds` histogram
  - `ai_tokens_used_total` counter (tracks your LLM bill)
  - `bull_queue_depth` gauge
  - `websocket_connections_active` gauge
- Grafana dashboard: p50/p95/p99 latency, error rate, queue depth, token cost/hour

**Deliverable:** Grafana dashboard live. Trigger an intentional error → Sentry alert arrives within 5 seconds.

---

### ✅ Phase 16 — GitHub Actions (CI/CD)
**Concept you learn:**
- Workflow triggers: `push`, `pull_request`, `workflow_dispatch`
- Matrix builds: test across Node 20 + 22 in one workflow
- Docker layer caching in Actions: makes builds 10x faster
- Branch protection: require CI to pass before merge
- Secrets management: `${{ secrets.STRIPE_KEY }}` never in code

**Feature you build:**
- `ci.yml`: on every PR → ESLint → TypeScript check → unit tests → Docker build
- `deploy.yml`: on merge to `main` → build Docker images → push to ECR → SSH into EC2 → pull + restart
- `preview.yml`: every PR gets a Vercel preview URL auto-commented on the PR
- Status badge in README

**Deliverable:** Open a PR → CI runs in 90 seconds → preview URL posted → merge → EC2 auto-deploys. The whole pipeline runs itself.

---

## How Every Phase Works

```
1. 📖  "Start Phase N" → I explain the concept (no code yet)
2. ❓  You ask questions until it clicks
3. 🏗️  We spec exactly what we're building in Nudge
4. 🛠️  Always use official CLI tools to initialize anything (pnpm init, npx tsc --init, create-next-app, etc.)
5. 🤖  AI writes the code — you read every line
6. 🔧  You run it, break it, ask "why does this work?"
7. 🚀  We deploy it
8. ✅  Next phase
```

> [!TIP]
> You don't need to do phases in order. If you already know Docker, skip to Phase 5 (WebSockets) — that's the crown jewel of this project and the most impressive thing to explain in an interview.

---

## Resume Bullets You'll Earn

By the end, your resume gets entries like:

- *"Engineered real-time WebSocket transcription gateway handling concurrent meeting streams with <500ms end-to-end latency"*
- *"Built Go billing service with Stripe idempotent webhooks achieving 100% billing accuracy under duplicate delivery"*
- *"Designed Python LLM pipeline chunking and summarizing meeting transcripts with structured JSON output via GPT-4o"*
- *"Optimized PostgreSQL full-text search with GIN indexes cutting search latency from 800ms to 18ms across 50k meetings"*
- *"Deployed 7-service architecture on AWS EC2 behind Nginx with Prometheus observability and GitHub Actions CI/CD"*

---

## Ready to Start?

> Type **`start Phase 1`** and we'll set up the monorepo, install TypeScript, and I'll explain exactly what interfaces, generics, and Zod schemas are before we write a single app file.
