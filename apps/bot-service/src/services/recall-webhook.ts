import crypto from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import type { BotStatus } from "@motivecho/types";

export interface RecallWebhookEvent {
  event?: string;
  data?: {
    bot_id?: string;
    bot?: { id?: string; metadata?: { meetingId?: string } };
    data?: { code?: string };
    meeting_metadata?: { meetingId?: string };
    video_url?: string;
    recording?: { media_shortcuts?: { video_mixed?: { data?: { download_url?: string } } } };
  };
}

const RECALL_STATUS_MAP: Record<string, BotStatus> = {
  joining_call: "joining",
  in_waiting_room: "joining",
  in_call_not_recording: "in_call",
  in_call_recording: "recording",
  recording_permission_allowed: "recording",
  call_ended: "completed",
  done: "completed",
  fatal: "failed",
};

export function mapRecallWebhookStatus(event: RecallWebhookEvent): BotStatus | undefined {
  const eventSuffix = event.event?.startsWith("bot.") ? event.event.slice(4) : "";
  const code = event.data?.data?.code ?? eventSuffix;
  return RECALL_STATUS_MAP[code];
}

export function extractRecallRecordingUrl(event: RecallWebhookEvent): string | undefined {
  return (
    event.data?.recording?.media_shortcuts?.video_mixed?.data?.download_url ??
    event.data?.video_url
  );
}

function getHeader(headers: IncomingHttpHeaders, name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Verifies a Recall.ai Standard Webhooks / Svix signature (`whsec_...`) against the raw request body.
 */
export function verifyRecallWebhookSignature(
  rawBody: Buffer | string,
  headers: IncomingHttpHeaders,
  secret: string,
  toleranceSeconds = 300
): boolean {
  if (!secret) return false;

  const prefix = headers["webhook-signature"] !== undefined ? "webhook" : "svix";
  const id = getHeader(headers, `${prefix}-id`);
  const ts = getHeader(headers, `${prefix}-timestamp`);
  const sigHeader = getHeader(headers, `${prefix}-signature`);

  if (!id || !ts || !sigHeader || !/^\d+$/.test(ts)) {
    return false;
  }

  if (toleranceSeconds > 0 && Math.abs(Date.now() / 1000 - Number(ts)) > toleranceSeconds) {
    return false;
  }

  const rawSecret = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  const key = Buffer.from(rawSecret, "base64");
  if (key.length === 0) return false;

  const expected = crypto
    .createHmac("sha256", key)
    .update(`${id}.${ts}.`)
    .update(rawBody)
    .digest();

  return sigHeader.split(/\s+/).some((entry) => {
    const [version, sig] = entry.split(",", 2);
    if (version !== "v1" || !sig) return false;
    const provided = Buffer.from(sig, "base64");
    return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
  });
}
