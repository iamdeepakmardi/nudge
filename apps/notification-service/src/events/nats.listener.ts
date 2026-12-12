import type { Queue } from "bullmq";
import { connect, StringCodec } from "nats";
import type { Logger } from "pino";
import { env } from "../config/env.js";
import type {
  ActionItemAssignedPayload,
  DigestPayload,
  EmailVerificationPayload,
  NotificationJobData,
  PasswordResetPayload,
  WorkspaceInvitePayload,
} from "../types.js";

export async function startNatsListener(
  notificationQueue: Queue<NotificationJobData>,
  logger: Logger
): Promise<void> {
  let backoffMs = 1000;
  const maxBackoffMs = 30_000;

  while (true) {
    let nc: Awaited<ReturnType<typeof connect>> | null = null;
    try {
      nc = await connect({ servers: env.NATS_URL, maxReconnectAttempts: -1 });
      backoffMs = 1000;
      const sc = StringCodec();
      logger.info({ natsUrl: env.NATS_URL }, "connected to NATS");

      const queue = "notification-workers";
      const digestSub = nc.subscribe("ai.complete", { queue });
      const resetSub = nc.subscribe("auth.password_reset", { queue });
      const verifySub = nc.subscribe("auth.email_verification", { queue });
      const inviteSub = nc.subscribe("workspace.invite", { queue });
      const actionItemSub = nc.subscribe("action_item.assigned", { queue });

      const consume = async <T extends NotificationJobData>(
        sub: ReturnType<Awaited<ReturnType<typeof connect>>["subscribe"]>,
        jobName: string
      ) => {
        for await (const msg of sub) {
          try {
            const payload = JSON.parse(sc.decode(msg.data)) as T;
            await notificationQueue.add(jobName, payload);
          } catch (err) {
            logger.warn({ err, jobName }, "Failed to parse or enqueue NATS notification");
          }
        }
      };

      await Promise.all([
        consume<DigestPayload>(digestSub, "send-digest"),
        consume<PasswordResetPayload>(resetSub, "send-password-reset"),
        consume<EmailVerificationPayload>(verifySub, "send-email-verification"),
        consume<WorkspaceInvitePayload>(inviteSub, "send-workspace-invite"),
        consume<ActionItemAssignedPayload>(actionItemSub, "send-action-item-assigned"),
      ]);
      logger.warn("NATS subscriptions ended, reconnecting...");
    } catch (err) {
      logger.warn({ err, retryInMs: backoffMs }, "NATS not reachable yet — retrying");
    } finally {
      if (nc) {
        await nc.close().catch(() => {});
      }
    }

    await new Promise((resolve) => setTimeout(resolve, backoffMs));
    backoffMs = Math.min(backoffMs * 2, maxBackoffMs);
  }
}
