import { env } from "../config/env.js";
import type { AiCompletePayload } from "../types.js";

export async function pushToSlack(payload: AiCompletePayload): Promise<boolean> {
  const url = payload.slackWebhookUrl ?? env.SLACK_WEBHOOK_URL;
  if (!url || !url.startsWith("https://")) return false;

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
    signal: AbortSignal.timeout(15_000),
  });
  return resp.ok;
}
