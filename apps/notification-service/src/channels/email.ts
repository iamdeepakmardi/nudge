import { env } from "../config/env.js";
import type { DigestPayload } from "../types.js";

export async function sendDigestEmail(data: DigestPayload): Promise<boolean> {
  if (!env.RESEND_API_KEY || !data.recipientEmail) {
    return false;
  }

  const subjectTitle = data.title ? `${data.title} (${data.meetingId})` : data.meetingId;
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [data.recipientEmail],
      subject: `Meeting Digest (${subjectTitle})`,
      text: `${data.summary ?? "Your meeting summary is ready."}`,
    }),
  });
  return resp.ok;
}
