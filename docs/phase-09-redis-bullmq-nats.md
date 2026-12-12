# Phase 9 — Redis + BullMQ + NATS (Async Layer)

## 1. Core Concepts
- **BullMQ + Redis**: Durable job queue with `attempts: 3` and exponential backoff (`1s → 2s → 4s`).
- **NATS → BullMQ**: NATS broadcasts real-time events (`ai.complete`); `notification-service` enqueues durable jobs into BullMQ so nothing is lost if a worker restarts.

## 2. What We Built
- [apps/notification-service/src/index.ts](file:///Users/deepakmardi/dev/motivecho/apps/notification-service/src/index.ts) — BullMQ `Queue` + `Worker` listening to NATS `ai.complete`.
