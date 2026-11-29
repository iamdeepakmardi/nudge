import { connect, StringCodec } from "nats";
import { initObservability } from "@nudge/observability";
import { env } from "./config/env.js";
import { handleAiComplete } from "./handlers/ai-complete.handler.js";
import { pushToNotion } from "./providers/notion.js";
import { pushToSlack } from "./providers/slack.js";
import type { AiCompletePayload } from "./types.js";

export { handleAiComplete, pushToNotion, pushToSlack };
export type { AiCompletePayload };

const obs = initObservability({ serviceName: "integration-service" });
const logger = obs.logger;

async function start() {
  try {
    const nc = await connect({ servers: env.NATS_URL });
    const sc = StringCodec();
    logger.info({ natsUrl: env.NATS_URL }, "connected to NATS");

    const sub = nc.subscribe("ai.complete");
    for await (const msg of sub) {
      try {
        const payload = JSON.parse(sc.decode(msg.data)) as AiCompletePayload;
        const results = await handleAiComplete(payload);
        obs.recordEvent("ai.complete", "ok");
        logger.info({ meetingId: payload.meetingId, ...results }, "fanned out integrations");
      } catch (err) {
        obs.recordEvent("ai.complete", "error");
        obs.captureError(err, { subject: "ai.complete" });
      }
    }
  } catch (err) {
    obs.captureError(err, { stage: "nats_connect" });
    logger.warn({ err }, "NATS not reachable yet — integration-service idle");
  }
}

if (process.env.NODE_ENV !== "test") {
  const port = Number(process.env.PORT ?? 4004);
  obs.startObservabilityServer(port);
  logger.info("Integration Service started");
  void start();
}
