import test from "node:test";
import assert from "node:assert/strict";
import {
  handleAiComplete,
  pushToNotion,
  pushToSlack,
} from "../dist/index.js";
import { pushToHubSpot } from "../dist/providers/hubspot.js";
import {
  decryptIntegrationConfig,
  decryptSecret,
  encryptIntegrationConfig,
  encryptSecret,
} from "@motivecho/db";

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
  assert.deepEqual(result, {
    slack: false,
    notion: false,
    hubspot: false,
    linear: false,
    jira: false,
    asana: false,
    salesforce: false,
    pipedrive: false,
    webhook: false,
  });
});

test("encryptSecret and decryptSecret round-trip and preserve legacy plaintext", () => {
  const cipher = encryptSecret("secret_notion_123");
  assert.ok(cipher.startsWith("v1:"));
  assert.notEqual(cipher, "secret_notion_123");
  assert.equal(decryptSecret(cipher), "secret_notion_123");
  assert.equal(decryptSecret("legacy-plaintext"), "legacy-plaintext");

  const encCfg = encryptIntegrationConfig({
    notionApiKey: "secret_abc",
    notionDatabaseId: "db_123",
  });
  assert.ok(encCfg.notionApiKey.startsWith("v1:"));
  assert.equal(encCfg.notionDatabaseId, "db_123");

  const decCfg = decryptIntegrationConfig(encCfg);
  assert.deepEqual(decCfg, { notionApiKey: "secret_abc", notionDatabaseId: "db_123" });
});

test("pushToNotion writes summary, decisions, and action items blocks", async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = null;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ id: "page_1" }), { status: 200 });
  };

  try {
    const ok = await pushToNotion({
      meetingId: "m-2",
      title: "Product Sync",
      summary: "Aligned on Q3 roadmap.",
      decisions: ["Ship v2 on Friday"],
      actionItems: [{ owner: "Alex", task: "Publish release notes", deadline: "Thu" }],
      notionApiKey: "secret_key",
      notionDatabaseId: "db_1",
    });
    assert.equal(ok, true);
    const types = capturedBody.children.map((b) => b.type);
    assert.deepEqual(types, [
      "heading_2",
      "paragraph",
      "heading_2",
      "bulleted_list_item",
      "heading_2",
      "to_do",
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pushToHubSpot wires hubspotDealId into associations", async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = null;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ id: "note_1" }), { status: 201 });
  };

  try {
    const ok = await pushToHubSpot({
      meetingId: "m-3",
      title: "Discovery Call",
      summary: "Customer interested in annual plan.",
      hubspotAccessToken: "pat-123",
      hubspotDealId: "987654321",
    });
    assert.equal(ok, true);
    assert.deepEqual(capturedBody.associations, [
      {
        to: { id: "987654321" },
        types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 214 }],
      },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("handleAiComplete does not leak global env Slack/Notion when workspace has no integration", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response("ok", { status: 200 });
  };

  try {
    const result = await handleAiComplete(
      { meetingId: "m-tenant", summary: "Confidential" },
      async () => ({ title: "Private Meeting" })
    );
    assert.deepEqual(result, {
    slack: false,
    notion: false,
    hubspot: false,
    linear: false,
    jira: false,
    asana: false,
    salesforce: false,
    pipedrive: false,
    webhook: false,
  });
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pushToNotion chunks summary exceeding 2000 characters", async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = null;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ id: "page_long" }), { status: 200 });
  };

  try {
    const longSummary = "A".repeat(4500);
    const ok = await pushToNotion({
      meetingId: "m-long",
      title: "Long Sync",
      summary: longSummary,
      notionApiKey: "secret_key",
      notionDatabaseId: "db_1",
    });
    assert.equal(ok, true);
    const paragraph = capturedBody.children.find((b) => b.type === "paragraph");
    assert.ok(paragraph.paragraph.rich_text.length >= 3);
    for (const rt of paragraph.paragraph.rich_text) {
      assert.ok(rt.text.content.length <= 2000);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pushToSlack rejects private/localhost URLs and does not fall back to global env", async () => {
  const prev = process.env.SLACK_WEBHOOK_URL;
  process.env.SLACK_WEBHOOK_URL = "https://hooks.slack.com/services/GLOBAL/BAD/LEAK";
  try {
    assert.equal(await pushToSlack({ meetingId: "m-1", summary: "Test" }), false);
    assert.equal(
      await pushToSlack({
        meetingId: "m-1",
        summary: "Test",
        slackWebhookUrl: "https://127.0.0.1/hook",
      }),
      false
    );
  } finally {
    if (prev === undefined) delete process.env.SLACK_WEBHOOK_URL;
    else process.env.SLACK_WEBHOOK_URL = prev;
  }
});

test("pushToNotion chunks decisions and caps children at 100 blocks", async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = null;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ id: "page_cap" }), { status: 200 });
  };

  try {
    const ok = await pushToNotion({
      meetingId: "m-cap",
      decisions: ["D".repeat(2500), ...Array.from({ length: 110 }, (_, i) => `Decision ${i}`)],
      notionApiKey: "secret_key",
      notionDatabaseId: "db_1",
    });
    assert.equal(ok, true);
    assert.ok(capturedBody.children.length <= 100);
    const firstBullet = capturedBody.children.find((b) => b.type === "bulleted_list_item");
    assert.equal(firstBullet.bulleted_list_item.rich_text.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
