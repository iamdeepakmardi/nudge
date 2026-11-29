import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import pino from "pino";
import client from "prom-client";
import { env } from "./lib/env.js";
import authRoutes from "./routes/auth.js";
import meetingRoutes from "./routes/meetings.js";
import calendarRoutes from "./routes/calendar.js";
import integrationRoutes from "./routes/integrations.js";
import billingRoutes from "./routes/billing.js";

const logger = pino({ name: "api-gateway" });
const app = express();

client.collectDefaultMetrics();
const httpDuration = new client.Histogram({
  name: "http_request_duration_seconds",
  help: "Duration of HTTP requests in seconds",
  labelNames: ["method", "path", "status"],
});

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

app.use((req, res, next) => {
  const end = httpDuration.startTimer({ method: req.method, path: req.path });
  res.on("finish", () => end({ status: String(res.statusCode) }));
  logger.info({ method: req.method, path: req.path }, "incoming request");
  next();
});

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "api-gateway" });
});

app.get("/metrics", async (_req, res) => {
  res.set("Content-Type", client.register.contentType);
  res.end(await client.register.metrics());
});

app.use("/auth", authRoutes);
app.use("/api/meetings", meetingRoutes);
app.use("/api/calendar", calendarRoutes);
app.use("/api/integrations", integrationRoutes);
app.use("/api/billing", billingRoutes);

// Global error handler — prevents stack traces leaking in production
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  logger.error({ err }, "unhandled error");
  res.status(500).json({ error: "Internal server error" });
});

app.listen(env.PORT, () => {
  logger.info(`API Gateway listening on http://localhost:${env.PORT}`);
});
