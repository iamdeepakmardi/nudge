# Phase 4 — Node.js API Gateway + Express + JWT

## 1. Core Concepts
- **API Gateway**: Single entry point handling auth, rate limiting, logging, and boundary validation.
- **Express Middleware Chain**: `req → rateLimiter → logger → authMiddleware (JWT) → validateBody (Zod) → handler`.
- **Stateless JWT**: `header.payload.signature` signed with `HMAC-SHA256` (`JWT_SECRET`) so any service can verify identity without a DB lookup.

## 2. What We Built
- [apps/api-gateway/.env.local](file:///Users/deepakmardi/dev/motivecho/apps/api-gateway/.env.local) — `PORT=4000`, `JWT_SECRET`
- [apps/api-gateway/src/middleware/auth.ts](file:///Users/deepakmardi/dev/motivecho/apps/api-gateway/src/middleware/auth.ts) — Bearer JWT verification
- [apps/api-gateway/src/middleware/validate.ts](file:///Users/deepakmardi/dev/motivecho/apps/api-gateway/src/middleware/validate.ts) — Zod boundary validation
- [apps/api-gateway/src/index.ts](file:///Users/deepakmardi/dev/motivecho/apps/api-gateway/src/index.ts) — Express gateway with `pino`, `express-rate-limit`, `/health`, `/auth/dev-token`, and `/api/meetings`
