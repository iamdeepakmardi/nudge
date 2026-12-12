# Motivecho Agent Rules

## Mandatory Testing Policy
Every new feature, API route, background worker, or bugfix **must** include automated tests before the task is considered complete.

### Test Folder & Naming Conventions
- **Node.js / TypeScript services** (`packages/types`, `apps/api-gateway`, `apps/bot-service`, `apps/streaming-gateway`, `apps/integration-service`, `apps/notification-service`):
  - Place tests in `<service>/test/*.test.mjs` using Node's built-in `node:test` runner and `node:assert/strict`.
  - Tests import compiled output from `../dist/...`, so always run `pnpm build` (or `pnpm --filter <pkg> build`) before running tests.
  - Guard any server startup (`app.listen` / `server.listen`) with `if (process.env.NODE_ENV !== "test")` so modules can be imported safely in tests.
- **Python services** (`apps/ai-service`, `apps/transcription-service`):
  - Place tests in `<service>/tests/test_*.py` using `unittest` (with `unittest.mock` for external DB, NATS, S3, and LLM/STT APIs so tests run offline in milliseconds).
  - Run with `<service>/.venv/bin/python -m unittest discover -s <service>/tests -p "test_*.py"`.
- **Go services** (`apps/billing-service`):
  - Place tests alongside packages as `*_test.go` and run `go test ./...`.
- **Frontend** (`apps/web`):
  - Run `pnpm --filter web build` / `npx tsc --noEmit` to verify type safety and Next.js App Router compilation. Also follow `apps/web/AGENTS.md`.

### Verification Checklist
Before finishing any code change:
1. Add or update tests covering the new behavior and edge cases (auth, error paths, retries, validation).
2. Run `pnpm build && pnpm test` for TypeScript/Node changes.
3. Run `pnpm test:python` for Python changes.
4. Confirm all tests pass without skipping or weakening assertions.
