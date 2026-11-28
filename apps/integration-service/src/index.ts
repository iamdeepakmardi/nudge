import { connect, StringCodec } from "nats";
import pino from "pino";

const logger = pino({ name: "integration-service" });
const NATS_URL = process.env.NATS_URL ?? "nats://localhost:4222";
const SLACK_WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL;

async function pushToSlack(meetingId: string, summary: string) {
  if (!SLACK_WEBHOOK_URL) return;
  await fetch(SLACK_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: `*Nudge Summary (${meetingId})*\n${summary}` }),
  });
}

async function start() {
  try {
    const nc = await connect({ servers: NATS_URL });
    const sc = StringCodec();
    logger.info({ NATS_URL }, "connected to NATS");

    const sub = nc.subscribe("ai.complete");
    for await (const msg of sub) {
      const payload = JSON.parse(sc.decode(msg.data)) as { meetingId: string; summary?: string };
      await Promise.allSettled([
        pushToSlack(payload.meetingId, payload.summary ?? "Summary ready in Nudge."),
      ]);
      logger.info({ meetingId: payload.meetingId }, "fanned out integrations");
    }
  } catch (err) {
    logger.warn({ err }, "NATS not reachable yet — integration-service idle");
  }
}

logger.info("Integration Service started");
void start();
