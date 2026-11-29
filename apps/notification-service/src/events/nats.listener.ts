import type { Queue } from "bullmq";
import { connect, StringCodec } from "nats";
import type { Logger } from "pino";
import { env } from "../config/env.js";
import type { DigestPayload } from "../types.js";

export async function startNatsListener(notificationQueue: Queue<DigestPayload>, logger: Logger): Promise<void> {
  try {
    const nc = await connect({ servers: env.NATS_URL });
    const sc = StringCodec();
    logger.info({ natsUrl: env.NATS_URL }, "connected to NATS");

    const sub = nc.subscribe("ai.complete");
    for await (const msg of sub) {
      const payload = JSON.parse(sc.decode(msg.data)) as DigestPayload;
      await notificationQueue.add("send-digest", payload);
    }
  } catch (err) {
    logger.warn({ err }, "NATS not reachable yet — worker running without NATS");
  }
}
