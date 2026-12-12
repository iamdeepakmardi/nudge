import crypto from "node:crypto";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { connect, StringCodec, type NatsConnection } from "nats";
import { z } from "zod";
import { initObservability } from "@motivecho/observability";
import { BotJoinRequestSchema } from "@motivecho/types";
import { env } from "./config/env.js";
import { createBotProvider } from "./providers/bot-provider.js";
import { BotOrchestrator, PrismaBotRepository } from "./services/bot-orchestrator.js";
import { verifyRecallWebhookSignature } from "./services/recall-webhook.js";

const obs = initObservability({ serviceName: "bot-service" });
const logger = obs.logger;
const app: Express = express();
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);
app.use(obs.expressMetricsMiddleware());
let natsConn: NatsConnection | null = null;
const provider = createBotProvider();
const repo = new PrismaBotRepository();
const orchestrator = new BotOrchestrator(provider, repo, logger, () => natsConn);

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "bot-service", provider: provider.name });
});

app.get("/metrics", obs.expressMetricsHandler());

export function requireServiceAuth(req: Request, res: Response, next: NextFunction) {
  const secret = process.env.INTERNAL_SERVICE_SECRET ?? env.INTERNAL_SERVICE_SECRET;
  const nodeEnv = process.env.NODE_ENV ?? env.NODE_ENV;
  if (!secret) {
    if (nodeEnv === "production") {
      res.status(503).json({ error: "Service authentication not configured" });
      return;
    }
    next();
    return;
  }

  const provided = req.headers["x-service-token"];
  if (typeof provided !== "string") {
    res.status(401).json({ error: "Missing service authentication token" });
    return;
  }

  const expectedBuf = Buffer.from(secret);
  const providedBuf = Buffer.from(provided);
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    res.status(401).json({ error: "Invalid service authentication token" });
    return;
  }

  next();
}

app.post("/bots/join", requireServiceAuth, async (req, res) => {
  const parsed = BotJoinRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid join request", details: parsed.error.issues });
    return;
  }
  try {
    const session = await orchestrator.join(parsed.data);
    res.status(202).json({ session });
  } catch (err) {
    logger.error({ err }, "bot join failed");
    res.status(502).json({ error: err instanceof Error ? err.message : "Failed to join meeting" });
  }
});

const LeaveSchema = z.object({ meetingId: z.uuid() });
app.post("/bots/leave", requireServiceAuth, async (req, res) => {
  const parsed = LeaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Valid meetingId is required" });
    return;
  }
  try {
    const session = await orchestrator.leave(parsed.data.meetingId);
    res.json({ session });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : "Failed to leave meeting" });
  }
});

app.get("/bots/:meetingId/status", requireServiceAuth, async (req, res) => {
  try {
    const session = await orchestrator.status(String(req.params.meetingId));
    res.json({ session });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : "Meeting not found" });
  }
});

app.post("/webhooks/recall", async (req, res) => {
  const webhookSecret = process.env.RECALL_WEBHOOK_SECRET ?? env.RECALL_WEBHOOK_SECRET;
  const nodeEnv = process.env.NODE_ENV ?? env.NODE_ENV;
  if (webhookSecret) {
    const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody ?? JSON.stringify(req.body ?? {});
    if (!verifyRecallWebhookSignature(rawBody, req.headers, webhookSecret)) {
      res.status(401).json({ error: "Invalid webhook signature" });
      return;
    }
  } else if (nodeEnv === "production") {
    res.status(401).json({ error: "Webhook secret not configured" });
    return;
  }
  await orchestrator.handleRecallWebhook(req.body);
  res.json({ received: true });
});

app.use(obs.expressErrorHandler());

async function startNats() {
  let backoffMs = 1000;
  const maxBackoffMs = 30_000;

  while (true) {
    let conn: Awaited<ReturnType<typeof connect>> | null = null;
    try {
      conn = await connect({ servers: env.NATS_URL, maxReconnectAttempts: -1 });
      natsConn = conn;
      backoffMs = 1000;
      const sc = StringCodec();
      logger.info({ natsUrl: env.NATS_URL }, "bot-service connected to NATS");

      const sub = conn.subscribe("meeting.started");
      for await (const msg of sub) {
        try {
          const data = JSON.parse(sc.decode(msg.data)) as {
            meetingId?: string;
            meetingUrl?: string;
            recordingMode?: string;
          };
          if (data.meetingId && data.meetingUrl && data.recordingMode === "bot") {
            await orchestrator.join({
              meetingId: data.meetingId,
              meetingUrl: data.meetingUrl,
              triggerPipeline: true,
            });
          }
        } catch (err) {
          logger.warn({ err }, "failed handling meeting.started event");
        }
      }
      logger.warn("bot-service NATS subscription ended, reconnecting...");
    } catch (err) {
      logger.warn({ err, retryInMs: backoffMs }, "NATS not reachable yet — retrying");
    } finally {
      if (conn) {
        await conn.close().catch(() => {});
        if (natsConn === conn) natsConn = null;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, backoffMs));
    backoffMs = Math.min(backoffMs * 2, maxBackoffMs);
  }
}

if (process.env.NODE_ENV !== "test") {
  app.listen(env.PORT, () => {
    logger.info(`Bot Service listening on http://localhost:${env.PORT} (provider=${provider.name})`);
    void startNats();
  });
}

export { app, orchestrator };
