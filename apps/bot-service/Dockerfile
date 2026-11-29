FROM node:20-alpine AS builder
WORKDIR /app
RUN corepack enable
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/types/package.json packages/types/
COPY packages/db/package.json packages/db/
COPY apps/bot-service/package.json apps/bot-service/
RUN pnpm install --frozen-lockfile --filter bot-service...
COPY packages/types packages/types
COPY packages/db packages/db
COPY apps/bot-service apps/bot-service
RUN pnpm --filter @nudge/types build && pnpm --filter @nudge/db exec prisma generate && pnpm --filter bot-service build

FROM node:20-alpine
WORKDIR /app
RUN corepack enable
COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/bot-service ./apps/bot-service
WORKDIR /app/apps/bot-service
EXPOSE 4003
CMD ["node", "dist/index.js"]
