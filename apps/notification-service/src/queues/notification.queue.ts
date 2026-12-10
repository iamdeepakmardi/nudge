import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";
import {
  sendActionItemAssignedEmail,
  sendEmailVerificationEmail,
  sendPasswordResetEmail,
  sendWorkspaceInviteEmail,
} from "../channels/email.js";
import { env } from "../config/env.js";
import { dispatchDigest } from "../services/digest.service.js";
import type {
  ActionItemAssignedPayload,
  DigestPayload,
  EmailVerificationPayload,
  NotificationJobData,
  PasswordResetPayload,
  WorkspaceInvitePayload,
} from "../types.js";

export function createNotificationQueue(logger: Logger): Queue<NotificationJobData> {
  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

  const notificationQueue = new Queue<NotificationJobData>("notifications", {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 1000 },
      removeOnComplete: true,
    },
  });

  const worker = new Worker<NotificationJobData>(
    "notifications",
    async (job) => {
      if (job.name === "send-password-reset") {
        const emailSent = await sendPasswordResetEmail(job.data as PasswordResetPayload);
        logger.info({ jobId: job.id, emailSent }, "processed password reset notification");
        return;
      }
      if (job.name === "send-email-verification") {
        const emailSent = await sendEmailVerificationEmail(job.data as EmailVerificationPayload);
        logger.info({ jobId: job.id, emailSent }, "processed email verification notification");
        return;
      }
      if (job.name === "send-workspace-invite") {
        const emailSent = await sendWorkspaceInviteEmail(job.data as WorkspaceInvitePayload);
        logger.info({ jobId: job.id, emailSent }, "processed workspace invite notification");
        return;
      }
      if (job.name === "send-action-item-assigned") {
        const emailSent = await sendActionItemAssignedEmail(job.data as ActionItemAssignedPayload);
        logger.info({ jobId: job.id, emailSent }, "processed action item assigned notification");
        return;
      }
      if (job.name === "send-digest") {
        const result = await dispatchDigest(job.data as DigestPayload);
        logger.info({ jobId: job.id, ...result }, "processed meeting digest notification");
        return;
      }
      logger.warn({ jobId: job.id, jobName: job.name }, "ignoring unknown notification job");
    },
    { connection }
  );

  worker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, err }, "notification job failed");
  });

  return notificationQueue;
}
