# Phase 16 — GitHub Actions (CI/CD)

## 1. Core Concepts
- **Triggers**: `push` and `pull_request` on `main`.
- **Caching**: `cache: pnpm` speeds up dependency installation across runs.
- **Polyglot CI**: Builds TypeScript (`@motivecho/types`, `api-gateway`, `streaming-gateway`, `notification-service`, `integration-service`, `web`) and Go (`billing-service`) in one workflow.

## 2. What We Built
- [.github/workflows/ci.yml](file:///Users/deepakmardi/dev/motivecho/.github/workflows/ci.yml) — Automated lint + build pipeline.
