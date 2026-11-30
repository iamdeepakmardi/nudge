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
  try {
    const nc = await connect({ servers: env.NATS_URL });
    const sc = StringCodec();
    logger.info({ natsUrl: env.NATS_URL }, "connected to NATS");

    const digestSub = nc.subscribe("ai.complete");
    const resetSub = nc.subscribe("auth.password_reset");
    const verifySub = nc.subscribe("auth.email_verification");
    const inviteSub = nc.subscribe("workspace.invite");
    const actionItemSub = nc.subscribe("action_item.assigned");

    await Promise.all([
      (async () => {
        for await (const msg of digestSub) {
          const payload = JSON.parse(sc.decode(msg.data)) as DigestPayload;
          await notificationQueue.add("send-digest", payload);
        }
      })(),
      (async () => {
        for await (const msg of resetSub) {
          const payload = JSON.parse(sc.decode(msg.data)) as PasswordResetPayload;
          await notificationQueue.add("send-password-reset", payload);
        }
      })(),
      (async () => {
        for await (const msg of verifySub) {
          const payload = JSON.parse(sc.decode(msg.data)) as EmailVerificationPayload;
          await notificationQueue.add("send-email-verification", payload);
        }
      })(),
      (async () => {
        for await (const msg of inviteSub) {
          const payload = JSON.parse(sc.decode(msg.data)) as WorkspaceInvitePayload;
          await notificationQueue.add("send-workspace-invite", payload);
        }
      })(),
      (async () => {
        for await (const msg of actionItemSub) {
          const payload = JSON.parse(sc.decode(msg.data)) as ActionItemAssignedPayload;
          await notificationQueue.add("send-action-item-assigned", payload);
        }
      })(),
    ]);
  } catch (err) {
    logger.warn({ err }, "NATS not reachable yet — worker running without NATS");
  }
}
