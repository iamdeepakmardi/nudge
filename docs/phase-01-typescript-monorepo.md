# Phase 1 — TypeScript + Monorepo Setup

## 1. Core Concepts
- **Type Erasure**: TypeScript checks types at compile time; `tsc` erases all types when outputting `.js`.
- **`interface` vs `type` vs `Zod`**:
  - `interface` / `type`: Compile-time only. Use `type` for unions and discriminated unions.
  - `Zod`: Runtime validation at system boundaries + `z.infer<typeof Schema>` for compile-time types.
- **Monorepo (`pnpm workspaces`)**: Links `packages/*` into `apps/*` via `workspace:*` so shared contracts stay in sync.

## 2. What We Built
- [pnpm-workspace.yaml](file:///Users/deepakmardi/dev/motivecho/pnpm-workspace.yaml)
- [packages/types/src/index.ts](file:///Users/deepakmardi/dev/motivecho/packages/types/src/index.ts) — `UserSchema`, `MeetingSchema`, `TranscriptSegmentSchema`, `NATSEventSchema`
- Root `pnpm build` (`pnpm -r build`) compiling all workspace packages.
