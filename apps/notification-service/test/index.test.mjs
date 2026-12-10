import test from "node:test";
import assert from "node:assert/strict";
import { dispatchDigest } from "../dist/index.js";

test("dispatchDigest returns false flags when email/slack env vars are unset", async () => {
  const result = await dispatchDigest({ meetingId: "m-1", summary: "Digest" });
  assert.deepEqual(result, { emailSent: false, slackSent: false });
});

test("dispatchDigest ignores encrypted v1 slackWebhookUrl and isolates partial channel failure", async () => {
  const { sendDigestSlack } = await import("../dist/channels/slack.js");
  const skipped = await sendDigestSlack({
    meetingId: "m-enc",
    summary: "Digest",
    slackWebhookUrl: "v1:iv:tag:cipher",
  });
  assert.equal(skipped, false);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("api.resend.com")) {
      return new Response(JSON.stringify({ id: "em_ok" }), { status: 200 });
    }
    return new Response("slack down", { status: 500 });
  };

  try {
    process.env.RESEND_API_KEY = "re_test_key";
    const result = await dispatchDigest({
      meetingId: "m-partial",
      recipientEmail: "alex@nudge.ai",
      summary: "Digest",
      slackWebhookUrl: "https://hooks.slack.com/services/T/B/X",
    });
    assert.deepEqual(result, { emailSent: true, slackSent: false });
  } finally {
    delete process.env.RESEND_API_KEY;
    globalThis.fetch = originalFetch;
  }
});
