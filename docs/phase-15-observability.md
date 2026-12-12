# Phase 15 — Prometheus + Observability

## 1. Core Concepts
- **Prometheus Metrics**:
  - **Counter**: monotonically increasing (e.g. `ai_tokens_used_total`).
  - **Gauge**: goes up and down (e.g. `websocket_connections_active`).
  - **Histogram**: latency buckets for p50/p95/p99 (`http_request_duration_seconds`).
- **RED Method**: Rate, Errors, Duration — the 3 metrics every service exposes.

## 2. What We Built
- `/metrics` endpoint in [apps/api-gateway/src/index.ts](file:///Users/deepakmardi/dev/motivecho/apps/api-gateway/src/index.ts) using `prom-client`.
- [infra/prometheus/prometheus.yml](file:///Users/deepakmardi/dev/motivecho/infra/prometheus/prometheus.yml) — Prometheus scrape configuration.
