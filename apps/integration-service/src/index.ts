import { connect, StringCodec } from "nats";
import pino from "pino";

const logger = pino({ name: "integration-service" });
const NATS_URL = process.env.NATS_URL ?? "nats://localhost:4222";
const SLACK_WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL;
const NOTION_API_KEY = process.env.NOTION_API_KEY;
const NOTION_DATABASE_ID = process.env.NOTION_DATABASE_ID;

export interface AiCompletePayload {
  meetingId: string;
  title?: string;
  summary?: string;
  actionItems?: Array<{ owner?: string; task?: string; deadline?: string }>;
  slackWebhookUrl?: string;
}

export async function pushToSlack(payload: AiCompletePayload) {
  const url = payload.slackWebhookUrl ?? SLACK_WEBHOOK_URL;
  if (!url) return false;
  const itemsText = (payload.actionItems ?? [])
    .map((i) => `• ${i.task ?? ""} (${i.owner ?? "Team"}${i.deadline ? ` — ${i.deadline}` : ""})`)
    .join("\n");
  const text = `*Nudge Summary (${payload.title ?? payload.meetingId})*\n${payload.summary ?? "Summary ready in Nudge."}${
    itemsText ? `\n\n*Action Items*\n${itemsText}` : ""
  }`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  return resp.ok;
}

export async function pushToNotion(payload: AiCompletePayload) {
  if (!NOTION_API_KEY || !NOTION_DATABASE_ID) return false;
  const resp = await fetch("https://api.notion.com/v1/pages", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${NOTION_API_KEY}`,
      "Notion-Version": "2022-06-28",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      parent: { database_id: NOTION_DATABASE_ID },
      properties: {
        Name: {
          title: [{ text: { content: payload.title ?? `Meeting ${payload.meetingId}` } }],
        },
      },
      children: [
        {
          object: "block",
          type: "paragraph",
          paragraph: {
            rich_text: [{ type: "text", text: { content: payload.summary ?? "Summary ready in Nudge." } }],
          },
        },
      ],
    }),
  });
  return resp.ok;
}

async function start() {
  try {
    const nc = await connect({ servers: NATS_URL });
    const sc = StringCodec();
    logger.info({ NATS_URL }, "connected to NATS");

    const sub = nc.subscribe("ai.complete");
    for await (const msg of sub) {
      const payload = JSON.parse(sc.decode(msg.data)) as AiCompletePayload;
      await Promise.allSettled([pushToSlack(payload), pushToNotion(payload)]);
      logger.info({ meetingId: payload.meetingId }, "fanned out integrations");
    }
  } catch (err) {
    logger.warn({ err }, "NATS not reachable yet — integration-service idle");
  }
}

if (process.env.NODE_ENV !== "test") {
  logger.info("Integration Service started");
  void start();
}
