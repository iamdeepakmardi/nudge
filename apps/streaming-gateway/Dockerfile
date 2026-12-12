# syntax=docker/dockerfile:1
FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@12.23.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/types/package.json ./packages/types/
COPY packages/db/package.json ./packages/db/
COPY packages/observability/package.json ./packages/observability/
COPY apps/web/package.json ./apps/web/
COPY apps/api-gateway/package.json ./apps/api-gateway/
COPY apps/streaming-gateway/package.json ./apps/streaming-gateway/
COPY apps/bot-service/package.json ./apps/bot-service/
COPY apps/integration-service/package.json ./apps/integration-service/
COPY apps/notification-service/package.json ./apps/notification-service/
RUN pnpm install --frozen-lockfile

FROM deps AS builder
COPY packages/types ./packages/types
COPY packages/db ./packages/db
COPY packages/observability ./packages/observability
COPY apps/streaming-gateway ./apps/streaming-gateway
RUN pnpm --filter @motivecho/types build \
  && pnpm --filter @motivecho/observability build \
  && pnpm --filter @motivecho/db exec prisma generate \
  && pnpm --filter streaming-gateway build

FROM node:22-alpine AS runner
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4001

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/types ./packages/types
COPY --from=builder /app/packages/db ./packages/db
COPY --from=builder /app/packages/observability ./packages/observability
COPY --from=builder /app/apps/streaming-gateway/package.json ./apps/streaming-gateway/
COPY --from=builder /app/apps/streaming-gateway/dist ./apps/streaming-gateway/dist
COPY --from=builder /app/apps/streaming-gateway/node_modules ./apps/streaming-gateway/node_modules

USER node
EXPOSE 4001
CMD ["node", "--experimental-strip-types", "apps/streaming-gateway/dist/index.js"]
