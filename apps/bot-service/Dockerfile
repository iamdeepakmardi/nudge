FROM node:22-alpine AS builder
RUN apk add --no-cache openssl && corepack enable && corepack prepare pnpm@12.23.0 --activate
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/types/package.json packages/types/
COPY packages/db/package.json packages/db/
COPY packages/observability/package.json packages/observability/
COPY apps/bot-service/package.json apps/bot-service/
RUN pnpm install --frozen-lockfile --filter bot-service...
COPY packages/types packages/types
COPY packages/db packages/db
COPY packages/observability packages/observability
COPY apps/bot-service apps/bot-service
RUN pnpm --filter @motivecho/types build \
  && pnpm --filter @motivecho/observability build \
  && pnpm --filter @motivecho/db exec prisma generate \
  && pnpm --filter bot-service build

FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/bot-service ./apps/bot-service
WORKDIR /app/apps/bot-service
EXPOSE 4003
CMD ["node", "--experimental-strip-types", "dist/index.js"]
