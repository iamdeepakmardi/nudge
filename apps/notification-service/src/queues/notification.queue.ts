import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";
import { env } from "../config/env.js";
import { dispatchDigest } from "../services/digest.service.js";
import type { DigestPayload } from "../types.js";

export function createNotificationQueue(logger: Logger): Queue<DigestPayload> {
  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

  const notificationQueue = new Queue<DigestPayload>("notifications", {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 1000 },
      removeOnComplete: true,
    },
  });

  const worker = new Worker<DigestPayload>(
    "notifications",
    async (job) => {
      const result = await dispatchDigest(job.data);
      logger.info({ jobId: job.id, ...result }, "processed meeting digest notification");
    },
    { connection }
  );

  worker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, err }, "notification job failed");
  });

  return notificationQueue;
}
