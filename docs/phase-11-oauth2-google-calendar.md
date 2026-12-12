# Phase 11 — OAuth2 + Google Calendar

## 1. Core Concepts
- **OAuth2 + PKCE**: Uses a SHA-256 `code_challenge` on the authorization redirect and `code_verifier` on token exchange so intercepted auth codes cannot be replayed.
- **Calendar Sync**: Queries `calendars/primary/events` and filters events with video links (`hangoutLink`) for auto-join scheduling.

## 2. What We Built
- [apps/api-gateway/src/routes/calendar.ts](file:///Users/deepakmardi/dev/motivecho/apps/api-gateway/src/routes/calendar.ts) — `GET /api/calendar/auth-url` and `GET /api/calendar/events`.
