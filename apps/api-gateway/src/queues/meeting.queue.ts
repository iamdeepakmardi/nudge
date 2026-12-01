import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";
import client from "prom-client";
import { env } from "../lib/env.js";
import {
  markMeetingFailed,
  runAiAnalysisAndPersist,
  type AnalyzeJobPayload,
} from "../services/ai-analysis.service.js";

const QUEUE_NAME = "meeting-analysis";

let connection: Redis | null = null;
let analysisQueue: Queue<AnalyzeJobPayload> | null = null;
let analysisWorker: Worker<AnalyzeJobPayload> | null = null;
let queueReady = false;
let queueMetricsInitialized = false;

export function isMeetingQueueReady(): boolean {
  return queueReady && analysisQueue !== null;
}

export function getRedisClient(): Redis | null {
  return queueReady && connection ? connection : null;
}

export function getAnalysisQueue(): Queue<AnalyzeJobPayload> | null {
  return queueReady && analysisQueue ? analysisQueue : null;
}

export function initQueueMetrics(registry: client.Registry): void {
  if (queueMetricsInitialized) return;
  queueMetricsInitialized = true;

  new client.Gauge({
    name: "bull_queue_depth",
    help: "Number of jobs in BullMQ meeting-analysis queue by state",
    labelNames: ["state"] as const,
    registers: [registry],
    async collect() {
      const states = ["waiting", "active", "failed", "delayed"] as const;
      if (!analysisQueue || !queueReady) {
        for (const state of states) {
          this.set({ state }, 0);
        }
        return;
      }
      try {
        const counts = await analysisQueue.getJobCounts(...states);
        for (const state of states) {
          this.set({ state }, counts[state] ?? 0);
        }
      } catch {
        // Ignore transient Redis errors during metrics scrape
      }
    },
  });
}

export async function initMeetingQueue(logger: Logger): Promise<void> {
  try {
    connection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    });

    connection.on("ready", () => {
      queueReady = true;
    });
    connection.on("error", (err) => {
      queueReady = false;
      logger.warn({ err: err.message }, "Redis connection warning in api-gateway");
    });

    await connection.connect();

    analysisQueue = new Queue<AnalyzeJobPayload>(QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: true,
      },
    });

    analysisWorker = new Worker<AnalyzeJobPayload>(
      QUEUE_NAME,
      async (job) => {
        await runAiAnalysisAndPersist(job.data);
        logger.info({ jobId: job.id, meetingId: job.data.meetingId }, "completed BullMQ meeting analysis");
      },
      { connection }
    );

    analysisWorker.on("failed", async (job, err) => {
      logger.error({ jobId: job?.id, meetingId: job?.data.meetingId, err }, "BullMQ meeting analysis failed");
      if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
        await markMeetingFailed(job.data.meetingId).catch((dbErr) =>
          logger.error({ dbErr, meetingId: job.data.meetingId }, "failed to mark meeting as failed")
        );
      }
    });

    queueReady = true;
    logger.info({ redisUrl: env.REDIS_URL }, "api-gateway BullMQ meeting-analysis queue ready");
  } catch (err) {
    queueReady = false;
    logger.warn({ err }, "Redis not reachable — api-gateway BullMQ queue disabled");
  }
}

export async function enqueueMeetingAnalysis(payload: AnalyzeJobPayload): Promise<boolean> {
  if (!isMeetingQueueReady() || !analysisQueue) return false;
  await analysisQueue.add("analyze-meeting", payload);
  return true;
}

export async function closeMeetingQueue(): Promise<void> {
  await analysisWorker?.close();
  await analysisQueue?.close();
  connection?.disconnect();
  queueReady = false;
}
