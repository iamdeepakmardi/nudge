import crypto from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";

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
