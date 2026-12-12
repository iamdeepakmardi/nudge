import net from "node:net";
import type { AiCompletePayload } from "../types.js";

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
