import { sendDigestEmail } from "../channels/email.js";
import { sendDigestSlack } from "../channels/slack.js";
import type { DigestPayload } from "../types.js";

export async function dispatchDigest(data: DigestPayload): Promise<{ emailSent: boolean; slackSent: boolean }> {
  const [emailSent, slackSent] = await Promise.all([sendDigestEmail(data), sendDigestSlack(data)]);
  return { emailSent, slackSent };
}
