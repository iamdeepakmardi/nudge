# Phase 10 — Integration Service (Webhooks Out)

## 1. Core Concepts
- **Webhook Fan-Out**: `Promise.allSettled` pushes `ai.complete` summaries to Slack, Notion, and HubSpot independently so one failure doesn't block the others.

## 2. What We Built
- [apps/integration-service/src/index.ts](file:///Users/deepakmardi/dev/motivecho/apps/integration-service/src/index.ts) — NATS `ai.complete` subscriber fanning out to Slack webhooks.
