# Phase 7 — Go + Dodo Payments Webhooks (Billing Service)

## 1. Core Concepts
- **Go**: Compiled binary, explicit `error` values, and fast HTTP handling.
- **Dodo Payments Webhook Verification**: Verifies `webhook-signature` (Standard Webhooks HMAC-SHA256 over `webhook-id.webhook-timestamp.body`).
- **Idempotency**: Stores `webhook-id` in `webhook_events` in Supabase Postgres (`ON CONFLICT DO NOTHING`) so duplicate deliveries are safely ignored.

## 2. What We Built
- [apps/billing-service/main.go](file:///Users/deepakmardi/dev/motivecho/apps/billing-service/main.go) — Go HTTP server on port `4002` with `GET /health` and `POST /webhooks/dodo`.
