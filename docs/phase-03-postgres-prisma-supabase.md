# Phase 3 — PostgreSQL + Prisma + Supabase

## 1. Core Concepts
- **Supabase Connection Strings**:
  - `DATABASE_URL` (**Transaction Pooler**, port `6543`, `?pgbouncer=true`): used by the app so serverless/microservices don't exhaust Postgres connections.
  - `DIRECT_URL` (**Direct**, port `5432`): used by Prisma migrations.
- **Relational Schema**: Normalized tables (`User`, `Workspace`, `Meeting`, `Participant`, `ActionItem`, `Integration`, `Subscription`) with foreign keys and cascade deletes.
- **Indexes**: `@@index([workspaceId, status])` for fast dashboard filtering; GIN full-text search index added in Phase 12.

## 2. What We Built
- [.env](file:///Users/deepakmardi/dev/motivecho/.env) — Supabase `DATABASE_URL` and `DIRECT_URL` (gitignored).
- [packages/db/prisma/schema.prisma](file:///Users/deepakmardi/dev/motivecho/packages/db/prisma/schema.prisma) — Full Motivecho relational schema.
