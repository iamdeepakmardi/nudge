import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { connect, StringCodec } from "nats";
import pino from "pino";

const logger = pino({ name: "notification-service" });
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const NATS_URL = process.env.NATS_URL ?? "nats://localhost:4222";

const connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null });

export const notificationQueue = new Queue("notifications", {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 1000 },
    removeOnComplete: true,
  },
});

const worker = new Worker(
  "notifications",
  async (job) => {
    logger.info({ jobId: job.id, data: job.data }, "sending meeting digest notification");
    // Email / Slack dispatch happens here
  },
  { connection }
);

worker.on("failed", (job, err) => {
  logger.error({ jobId: job?.id, err }, "notification job failed");
});

async function startNatsListener() {
  try {
    const nc = await connect({ servers: NATS_URL });
    const sc = StringCodec();
    logger.info({ NATS_URL }, "connected to NATS");

    const sub = nc.subscribe("ai.complete");
    for await (const msg of sub) {
      const payload = JSON.parse(sc.decode(msg.data));
      await notificationQueue.add("send-digest", payload);
    }
  } catch (err) {
    logger.warn({ err }, "NATS not reachable yet — worker running without NATS");
  }
}

logger.info("Notification Service started");
void startNatsListener();
