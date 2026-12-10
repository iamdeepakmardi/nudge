import { env } from "../config/env.js";
import type { DigestPayload } from "../types.js";

export async function sendDigestSlack(data: DigestPayload): Promise<boolean> {
  const webhookUrl = data.slackWebhookUrl ?? env.SLACK_WEBHOOK_URL;
  if (!webhookUrl || !webhookUrl.startsWith("https://")) {
    return false;
  }

  const headerTitle = data.title ?? data.meetingId;
  const itemsText = (data.actionItems ?? [])
    .map((i) => `• ${i.task ?? ""} (${i.owner ?? "Team"}${i.deadline ? ` — ${i.deadline}` : ""})`)
    .join("\n");
  const resp = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: `*Meeting Digest (${headerTitle})*\n${data.summary ?? "Your meeting summary is ready."}${
        itemsText ? `\n\n*Action Items*\n${itemsText}` : ""
      }`,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) {
    throw new Error(`Slack webhook failed (${resp.status})`);
  }
  return true;
}
