# Phase 2 — Next.js Frontend

## 1. Core Concepts
- **App Router & Server Components (RSC)**: Components are Server Components by default (run on the server, zero client JS). Add `"use client"` only when you need `useState`, `useEffect`, or browser events.
- **TanStack Query & React Context**: TanStack Query owns server/API state and caching; React Context (`WorkspaceProvider`) owns lightweight client workspace state.
- **Shadcn/ui + Tailwind CSS**: Shadcn copies accessible components into `src/components/ui/` so you own the code.

## 2. What We Built
- [src/app/page.tsx](file:///Users/deepakmardi/dev/motivecho/apps/web/src/app/page.tsx) — Landing page (`/`)
- [src/app/login/page.tsx](file:///Users/deepakmardi/dev/motivecho/apps/web/src/app/login/page.tsx) — Mock login page (`/login`, OAuth2 wired in Phase 11)
- [src/components/app-shell.tsx](file:///Users/deepakmardi/dev/motivecho/apps/web/src/components/app-shell.tsx) — Responsive Sidebar + Topbar
- [src/app/dashboard/page.tsx](file:///Users/deepakmardi/dev/motivecho/apps/web/src/app/dashboard/page.tsx) — Meeting list, search, and status filters
- [src/app/meeting/[id]/page.tsx](file:///Users/deepakmardi/dev/motivecho/apps/web/src/app/meeting/[id]/page.tsx) — Transcript viewer, AI summary, action items, speaker breakdown
- [src/app/settings/page.tsx](file:///Users/deepakmardi/dev/motivecho/apps/web/src/app/settings/page.tsx) — Slack & Notion integration toggles
