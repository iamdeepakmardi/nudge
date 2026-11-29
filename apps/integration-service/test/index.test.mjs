import test from "node:test";
import assert from "node:assert/strict";
import { handleAiComplete, pushToSlack, pushToNotion } from "../dist/index.js";

test("pushToSlack returns false when no webhook is configured", async () => {
  const ok = await pushToSlack({ meetingId: "m-1", summary: "Test" });
  assert.equal(ok, false);
});

test("pushToNotion returns false when Notion env vars are unset", async () => {
  const ok = await pushToNotion({ meetingId: "m-1", summary: "Test" });
  assert.equal(ok, false);
});

test("handleAiComplete respects disabled per-workspace integration settings", async () => {
  const result = await handleAiComplete(
    { meetingId: "m-1", summary: "Test", slackWebhookUrl: "https://hooks.slack.com/services/T/B/X" },
    async () => ({
      title: "Sprint Sync",
      slack: { enabled: false, webhookUrl: "https://hooks.slack.com/services/T/B/X" },
      notion: { enabled: false, webhookUrl: null },
    })
  );
  assert.deepEqual(result, { slack: false, notion: false, hubspot: false });
});
