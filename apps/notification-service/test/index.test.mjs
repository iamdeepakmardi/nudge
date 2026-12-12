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
      recipientEmail: "alex@motivecho.ai",
      summary: "Digest",
      slackWebhookUrl: "https://hooks.slack.com/services/T/B/X",
    });
    assert.deepEqual(result, { emailSent: true, slackSent: false });
  } finally {
    delete process.env.RESEND_API_KEY;
    globalThis.fetch = originalFetch;
  }
});

test("sendDigestSlack ignores global env fallback and rejects private/localhost URLs", async () => {
  const { sendDigestSlack } = await import("../dist/channels/slack.js");
  const prev = process.env.SLACK_WEBHOOK_URL;
  process.env.SLACK_WEBHOOK_URL = "https://hooks.slack.com/services/GLOBAL/BAD/LEAK";
  try {
    assert.equal(await sendDigestSlack({ meetingId: "m-1", summary: "Digest" }), false);
    assert.equal(
      await sendDigestSlack({
        meetingId: "m-1",
        summary: "Digest",
        slackWebhookUrl: "https://169.254.169.254/latest/meta-data/",
      }),
      false
    );
  } finally {
    if (prev === undefined) delete process.env.SLACK_WEBHOOK_URL;
    else process.env.SLACK_WEBHOOK_URL = prev;
  }
});

test("dispatchDigest throws when all enabled channels fail so BullMQ retries", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("upstream error", { status: 500 });

  try {
    process.env.RESEND_API_KEY = "re_test_key";
    await assert.rejects(() =>
      dispatchDigest({
        meetingId: "m-all-fail",
        recipientEmail: "alex@motivecho.ai",
        summary: "Digest",
        slackWebhookUrl: "https://hooks.slack.com/services/T/B/X",
      })
    );
  } finally {
    delete process.env.RESEND_API_KEY;
    globalThis.fetch = originalFetch;
  }
});
