import net from "node:net";
import type { DigestPayload } from "../types.js";

function isSafeWebhookUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }
  if (net.isIPv4(host)) {
    const [a = 0, b = 0] = host.split(".").map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return false;
    }
  }
  if (net.isIPv6(host)) {
    if (host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) {
      return false;
    }
  }
  return true;
}

export async function sendDigestSlack(data: DigestPayload): Promise<boolean> {
  const webhookUrl = data.slackWebhookUrl;
  if (!webhookUrl || !isSafeWebhookUrl(webhookUrl)) {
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
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) {
    throw new Error(`Slack webhook failed (${resp.status})`);
  }
  return true;
}
