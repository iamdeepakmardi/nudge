import { env } from "../config/env.js";
import type { DigestPayload } from "../types.js";

export async function sendDigestSlack(data: DigestPayload): Promise<boolean> {
  const webhookUrl = data.slackWebhookUrl ?? env.SLACK_WEBHOOK_URL;
  if (!webhookUrl) {
    return false;
  }

  const headerTitle = data.title ?? data.meetingId;
  const resp = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: `*Meeting Digest (${headerTitle})*\n${data.summary ?? "Your meeting summary is ready."}`,
    }),
  });
  if (!resp.ok) {
    throw new Error(`Slack webhook failed (${resp.status})`);
  }
  return true;
}
