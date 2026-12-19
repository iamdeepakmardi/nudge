import crypto from "node:crypto";
import type { AiCompletePayload } from "../types.js";
import { isSafeWebhookUrl } from "./url-guard.js";

export async function pushToWebhook(payload: AiCompletePayload): Promise<boolean> {
  const webhookUrl = payload.webhookUrl;
  if (!webhookUrl || !isSafeWebhookUrl(webhookUrl)) return false;

  const eventPayload = JSON.stringify({
    event: "meeting.ai_complete",
    timestamp: new Date().toISOString(),
    data: {
      meetingId: payload.meetingId,
      workspaceId: payload.workspaceId,
      title: payload.title,
      summary: payload.summary,
      decisions: payload.decisions ?? [],
      actionItems: payload.actionItems ?? [],
    },
  });

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Motivecho-Event": "meeting.ai_complete",
  };
  if (payload.webhookSecret) {
    const signature = crypto
      .createHmac("sha256", payload.webhookSecret)
      .update(eventPayload)
      .digest("hex");
    headers["X-Motivecho-Signature"] = `sha256=${signature}`;
  }

  const resp = await fetch(webhookUrl, {
    method: "POST",
    headers,
    body: eventPayload,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });

  return resp.ok;
}
