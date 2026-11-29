import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { connect, StringCodec } from "nats";
import pino from "pino";

const logger = pino({ name: "notification-service" });
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const NATS_URL = process.env.NATS_URL ?? "nats://localhost:4222";
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const EMAIL_FROM = process.env.EMAIL_FROM ?? "Nudge <noreply@nudge.ai>";
const SLACK_WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL;

export interface DigestPayload {
  meetingId: string;
  recipientEmail?: string;
  summary?: string;
  actionItems?: Array<{ owner?: string; task?: string; deadline?: string }>;
}

export async function dispatchDigest(data: DigestPayload): Promise<{ emailSent: boolean; slackSent: boolean }> {
  let emailSent = false;
  let slackSent = false;

  if (RESEND_API_KEY && data.recipientEmail) {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [data.recipientEmail],
        subject: `Meeting Digest (${data.meetingId})`,
        text: `${data.summary ?? "Your meeting summary is ready."}`,
      }),
    });
    emailSent = resp.ok;
  }

  if (SLACK_WEBHOOK_URL) {
    const resp = await fetch(SLACK_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `*Meeting Digest (${data.meetingId})*\n${data.summary ?? "Your meeting summary is ready."}`,
      }),
    });
    slackSent = resp.ok;
  }

  return { emailSent, slackSent };
}

if (process.env.NODE_ENV !== "test") {
  const connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null });

  const notificationQueue = new Queue("notifications", {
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
      const result = await dispatchDigest(job.data as DigestPayload);
      logger.info({ jobId: job.id, ...result }, "processed meeting digest notification");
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
        const payload = JSON.parse(sc.decode(msg.data)) as DigestPayload;
        await notificationQueue.add("send-digest", payload);
      }
    } catch (err) {
      logger.warn({ err }, "NATS not reachable yet — worker running without NATS");
    }
  }

  logger.info("Notification Service started");
  void startNatsListener();
}
