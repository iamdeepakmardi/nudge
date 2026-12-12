import { sendDigestEmail } from "../channels/email.js";
import { sendDigestSlack } from "../channels/slack.js";
import type { DigestPayload } from "../types.js";

export async function dispatchDigest(data: DigestPayload): Promise<{ emailSent: boolean; slackSent: boolean }> {
  const [emailRes, slackRes] = await Promise.allSettled([
    sendDigestEmail(data),
    sendDigestSlack(data),
  ]);
  if (emailRes.status === "rejected" && slackRes.status === "rejected") {
    throw emailRes.reason instanceof Error
      ? emailRes.reason
      : new Error("All digest delivery channels failed");
  }
  return {
    emailSent: emailRes.status === "fulfilled" ? emailRes.value : false,
    slackSent: slackRes.status === "fulfilled" ? slackRes.value : false,
  };
}
