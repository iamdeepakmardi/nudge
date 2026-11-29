import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { ensureFullTextIndexes } from "@nudge/db";
import { initObservability } from "@nudge/observability";
import { env } from "./lib/env.js";
import { closeNats, initNats } from "./events/nats.js";
import { closeMeetingQueue, initMeetingQueue } from "./queues/meeting.queue.js";
import authRoutes from "./routes/auth.js";
import meetingRoutes from "./routes/meetings.js";
import calendarRoutes from "./routes/calendar.js";
import integrationRoutes from "./routes/integrations.js";
import billingRoutes from "./routes/billing.js";
import workspaceRoutes from "./routes/workspaces.js";

const obs = initObservability({ serviceName: "api-gateway" });
const logger = obs.logger;
const app = express();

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

// Global error handler — prevents stack traces leaking in production
app.use(obs.expressErrorHandler() as (err: Error, req: Request, res: Response, next: NextFunction) => void);

const server = app.listen(env.PORT, () => {
  logger.info(`API Gateway listening on http://localhost:${env.PORT}`);
  void initNats(logger);
  void initMeetingQueue(logger);
  void ensureFullTextIndexes().catch((err) => logger.warn({ err }, "GIN index init skipped"));
});

async function shutdown() {
  await closeNats();
  await closeMeetingQueue();
  server.close();
}

process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
