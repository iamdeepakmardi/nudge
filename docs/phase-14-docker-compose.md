# Phase 14 — Docker + Docker Compose

## 1. Core Concepts
- **Multi-stage builds**: Separate build dependencies from tiny runtime images.
- **Compose networking**: Services communicate by service name (`nats:4222`, `redis:6379`).
- **Health checks**: `redis-cli ping` ensures Redis is ready before workers connect.

## 2. What We Built
- [infra/docker-compose.yml](file:///Users/deepakmardi/dev/motivecho/infra/docker-compose.yml) — Local NATS (`4222`) + Redis (`6379`) infrastructure.
