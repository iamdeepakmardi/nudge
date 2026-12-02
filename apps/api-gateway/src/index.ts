import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import rateLimit, { MemoryStore, type Options, type Store } from "express-rate-limit";
import { RedisStore, type RedisReply } from "rate-limit-redis";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import { ensureFullTextIndexes } from "@nudge/db";
import { initObservability } from "@nudge/observability";
import { env } from "./lib/env.js";
import { authMiddleware } from "./middleware/auth.js";
import { closeNats, initNats } from "./events/nats.js";
import {
  closeMeetingQueue,
  getAnalysisQueue,
  getRedisClient,
  initMeetingQueue,
  initQueueMetrics,
} from "./queues/meeting.queue.js";
import authRoutes from "./routes/auth.js";
import meetingRoutes from "./routes/meetings.js";
import calendarRoutes from "./routes/calendar.js";
import integrationRoutes from "./routes/integrations.js";
import billingRoutes from "./routes/billing.js";
import workspaceRoutes from "./routes/workspaces.js";
import seriesRoutes from "./routes/series.js";

const obs = initObservability({ serviceName: "api-gateway" });
const logger = obs.logger;
initQueueMetrics(obs.registry);

const app = express();

function createResilientRateLimitStore(): Store {
  const fallback = new MemoryStore();
  let redisStore: RedisStore | null = null;
  let storedOptions: Options | null = null;

  const getRedisStore = (): RedisStore | null => {
    const redis = getRedisClient();
    if (!redis) return null;
    if (!redisStore) {
      redisStore = new RedisStore({
        sendCommand: (command: string, ...args: string[]) =>
          redis.call(command, ...args) as Promise<RedisReply>,
      });
      if (storedOptions) {
        redisStore.init(storedOptions);
      }
    }
    return redisStore;
  };

  return {
    init(options) {
      storedOptions = options;
      fallback.init(options);
    },
    async increment(key) {
      const store = getRedisStore();
      if (store) {
        try {
          return await store.increment(key);
        } catch {
          // Fall back to in-memory store when Redis is unavailable
        }
      }
      return fallback.increment(key);
    },
    async decrement(key) {
      const store = getRedisStore();
      if (store) {
        try {
          return await store.decrement(key);
        } catch {
          // Fall back to in-memory store
        }
      }
      return fallback.decrement(key);
    },
    async resetKey(key) {
      const store = getRedisStore();
      if (store) {
        try {
          return await store.resetKey(key);
        } catch {
          // Fall back to in-memory store
        }
      }
      return fallback.resetKey(key);
    },
  };
}

app.use(
  cors({
    origin: env.CORS_ORIGIN,
    credentials: true,
  })
);
app.use(express.json({ limit: "25mb" }));

app.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    store: createResilientRateLimitStore(),
  })
);

app.use(obs.expressMetricsMiddleware());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "api-gateway" });
});

app.get("/metrics", obs.expressMetricsHandler());

app.use("/auth", authRoutes);
app.use("/api/meetings", meetingRoutes);
app.use("/api/calendar", calendarRoutes);
app.use("/api/integrations", integrationRoutes);
app.use("/api/billing", billingRoutes);
app.use("/api/workspaces", workspaceRoutes);
app.use("/api/series", seriesRoutes);

const bullBoardRouter = express.Router();
let bullBoardMounted = false;
app.use("/admin/queues", authMiddleware, (req, res, next) => {
  if (!bullBoardMounted) {
    res.status(503).json({ error: "Bull Board unavailable (Redis offline)" });
    return;
  }
  bullBoardRouter(req, res, next);
});

// Global error handler — prevents stack traces leaking in production
app.use(obs.expressErrorHandler() as (err: Error, req: Request, res: Response, next: NextFunction) => void);

const server = app.listen(env.PORT, () => {
  logger.info(`API Gateway listening on http://localhost:${env.PORT}`);
  void initNats(logger);
  void initMeetingQueue(logger).then(() => {
    const queue = getAnalysisQueue();
    if (queue && !bullBoardMounted) {
      const serverAdapter = new ExpressAdapter();
      serverAdapter.setBasePath("/admin/queues");
      createBullBoard({
        queues: [new BullMQAdapter(queue)],
        serverAdapter,
      });
      bullBoardRouter.use(serverAdapter.getRouter());
      bullBoardMounted = true;
      logger.info("Bull Board mounted at /admin/queues");
    }
  });
  void ensureFullTextIndexes().catch((err) => logger.warn({ err }, "GIN index init skipped"));
});

async function shutdown() {
  await closeNats();
  await closeMeetingQueue();
  server.close();
}

process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
