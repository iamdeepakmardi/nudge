import { sendDigestEmail } from "../channels/email.js";
import { sendDigestSlack } from "../channels/slack.js";
import type { DigestPayload } from "../types.js";

export async function dispatchDigest(data: DigestPayload): Promise<{ emailSent: boolean; slackSent: boolean }> {
  const [emailRes, slackRes] = await Promise.allSettled([
    sendDigestEmail(data),
    sendDigestSlack(data),
  ]);
  return {
    emailSent: emailRes.status === "fulfilled" ? emailRes.value : false,
    slackSent: slackRes.status === "fulfilled" ? slackRes.value : false,
  };
}
