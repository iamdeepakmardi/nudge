import test from "node:test";
import assert from "node:assert/strict";

process.env.RESEND_API_KEY = "re_test_key";
process.env.SLACK_WEBHOOK_URL = "https://hooks.slack.com/services/T/B/X";

const {
  sendDigestEmail,
  sendPasswordResetEmail,
  sendEmailVerificationEmail,
  sendWorkspaceInviteEmail,
  sendActionItemAssignedEmail,
} = await import("../dist/channels/email.js");
const { sendDigestSlack } = await import("../dist/channels/slack.js");

test("email channel throws on non-OK Resend response so BullMQ retries", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("rate limited", { status: 429 });

  try {
    await assert.rejects(
      () =>
        sendDigestEmail({
          meetingId: "m-1",
          recipientEmail: "alex@motivecho.ai",
          summary: "Summary",
        }),
      /Resend API error \(429\)/
    );
    await assert.rejects(
      () =>
        sendPasswordResetEmail({
          email: "alex@motivecho.ai",
          resetUrl: "https://app.motivecho.ai/reset?t=1",
        }),
      /Resend API error \(429\)/
    );
    await assert.rejects(
      () =>
        sendEmailVerificationEmail({
          email: "alex@motivecho.ai",
          verifyUrl: "https://app.motivecho.ai/verify?t=1",
        }),
      /Resend API error \(429\)/
    );
    await assert.rejects(
      () =>
        sendWorkspaceInviteEmail({
          email: "alex@motivecho.ai",
          workspaceName: "Acme",
          inviterName: "Sam",
          inviteUrl: "https://app.motivecho.ai/signup?invite=1",
        }),
      /Resend API error \(429\)/
    );
    await assert.rejects(
      () =>
        sendActionItemAssignedEmail({
          meetingId: "m-1",
          assigneeEmail: "alex@motivecho.ai",
          task: "Send notes",
          meetingTitle: "Weekly Sync",
        }),
      /Resend API error \(429\)/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("email channel returns true on HTTP 200", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ id: "em_1" }), { status: 200 });

  try {
    const ok = await sendDigestEmail({
      meetingId: "m-1",
      recipientEmail: "alex@motivecho.ai",
      summary: "Summary",
    });
    assert.equal(ok, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("slack channel throws on non-OK webhook response and returns true on 200", async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async () => new Response("server error", { status: 500 });
  try {
    await assert.rejects(
      () =>
        sendDigestSlack({
          meetingId: "m-1",
          summary: "Digest",
          slackWebhookUrl: "https://hooks.slack.com/services/T/B/X",
        }),
      /Slack webhook failed \(500\)/
    );

    globalThis.fetch = async () => new Response("ok", { status: 200 });
    const ok = await sendDigestSlack({
      meetingId: "m-1",
      summary: "Digest",
      slackWebhookUrl: "https://hooks.slack.com/services/T/B/X",
    });
    assert.equal(ok, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
