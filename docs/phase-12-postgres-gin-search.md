# Phase 12 — PostgreSQL Advanced (GIN Full-Text Search)

## 1. Core Concepts
- **GIN Index**: Generalized Inverted Index on `to_tsvector('english', title || ' ' || coalesce("aiSummary", ''))` for <20ms full-text search.
- **`plainto_tsquery`**: Safely parses user search input into a Postgres full-text query.

## 2. What We Built
- Created `meeting_fts_idx` GIN index on `"Meeting"` in Supabase.
- Added `GET /api/meetings/search?q=...` in [apps/api-gateway/src/routes/meetings.ts](file:///Users/deepakmardi/dev/motivecho/apps/api-gateway/src/routes/meetings.ts).
