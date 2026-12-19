import type { AiCompletePayload } from "../types.js";
import { isSafeWebhookUrl } from "./url-guard.js";

export async function pushToSlack(payload: AiCompletePayload): Promise<boolean> {
  const url = payload.slackWebhookUrl;
  if (!url || !isSafeWebhookUrl(url)) return false;

  const itemsText = (payload.actionItems ?? [])
    .map((i) => `• ${i.task ?? ""} (${i.owner ?? "Team"}${i.deadline ? ` — ${i.deadline}` : ""})`)
    .join("\n");

  const text = `*Motivecho Summary (${payload.title ?? payload.meetingId})*\n${payload.summary ?? "Summary ready in Motivecho."}${
    itemsText ? `\n\n*Action Items*\n${itemsText}` : ""
  }`;

  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  return resp.ok;
}
