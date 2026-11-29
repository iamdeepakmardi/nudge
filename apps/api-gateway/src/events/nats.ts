import { connect, StringCodec, type NatsConnection } from "nats";
import type { Logger } from "pino";
import { prisma } from "@nudge/db";
import { env } from "../lib/env.js";

const sc = StringCodec();
let nc: NatsConnection | null = null;
let connected = false;

export function isNatsConnected(): boolean {
  return connected && nc !== null && !nc.isClosed();
}

export async function publishNatsEvent(subject: string, payload: unknown): Promise<boolean> {
  if (!isNatsConnected() || !nc) return false;
  try {
    nc.publish(subject, sc.encode(JSON.stringify(payload)));
    await nc.flush();
    return true;
  } catch {
    return false;
  }
}

export async function initNats(logger: Logger): Promise<void> {
  try {
    nc = await connect({
      servers: env.NATS_URL,
      reconnect: true,
      maxReconnectAttempts: -1,
      reconnectTimeWait: 2000,
    });
    connected = true;
    logger.info({ natsUrl: env.NATS_URL }, "api-gateway connected to NATS");

    void (async () => {
      if (!nc) return;
      for await (const status of nc.status()) {
        if (status.type === "disconnect" || status.type === "error") {
          connected = false;
        } else if (status.type === "reconnect") {
          connected = true;
        }
      }
    })();

    // Listen for ai.failed so meetings never remain stuck in processing
    const failedSub = nc.subscribe("ai.failed");
    void (async () => {
      for await (const msg of failedSub) {
        try {
          const data = JSON.parse(sc.decode(msg.data)) as { meetingId?: string; error?: string };
          if (data.meetingId) {
            await prisma.meeting.update({
              where: { id: data.meetingId },
              data: { status: "failed" },
            });
            logger.warn({ meetingId: data.meetingId, error: data.error }, "marked meeting failed after ai.failed");
          }
        } catch (err) {
          logger.error({ err }, "failed handling ai.failed event");
        }
      }
    })();
  } catch (err) {
    connected = false;
    logger.warn({ err }, "NATS not reachable yet — api-gateway will use BullMQ/fallback");
  }
}

export async function closeNats(): Promise<void> {
  if (nc && !nc.isClosed()) {
    await nc.close();
  }
  nc = null;
  connected = false;
}
