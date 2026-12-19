import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.NODE_ENV = "test";

const { handleAiComplete } = await import("../dist/index.js");
const { pushToLinear } = await import("../dist/providers/linear.js");
const { pushToJira } = await import("../dist/providers/jira.js");
const { pushToAsana } = await import("../dist/providers/asana.js");
const { pushToSalesforce } = await import("../dist/providers/salesforce.js");
const { pushToPipedrive } = await import("../dist/providers/pipedrive.js");
const { pushToWebhook } = await import("../dist/providers/webhook.js");

test("pushToLinear creates GraphQL issues for action items", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url, headers: init?.headers, body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ data: { issueCreate: { success: true } } }), { status: 200 });
  };
  try {
    const ok = await pushToLinear({
      meetingId: "m-lin",
      title: "Sprint Planning",
      summary: "Aligned on deliverables",
      actionItems: [{ owner: "Alex", task: "Ship OAuth", deadline: "Fri" }],
      linearApiKey: "lin_api_secret",
      linearTeamId: "team-uuid-1",
    });
    assert.equal(ok, true);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "https://api.linear.app/graphql");
    assert.equal(requests[0].headers.Authorization, "lin_api_secret");
    assert.equal(requests[0].body.variables.input.teamId, "team-uuid-1");
    assert.ok(requests[0].body.variables.input.title.includes("Ship OAuth"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pushToJira creates Jira issues with Basic auth", async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url, headers: init?.headers, body: JSON.parse(String(init?.body ?? "{}")) };
    return new Response(JSON.stringify({ key: "ENG-101" }), { status: 201 });
  };
  try {
    const ok = await pushToJira({
      meetingId: "m-jira",
      title: "Bug Triage",
      summary: "Reviewed P1s",
      actionItems: [{ owner: "Sam", task: "Fix timeout" }],
      jiraBaseUrl: "https://acme.atlassian.net/",
      jiraEmail: "bot@acme.com",
      jiraApiToken: "jira_tok",
      jiraProjectKey: "ENG",
    });
    assert.equal(ok, true);
    assert.equal(captured.url, "https://acme.atlassian.net/rest/api/3/issue");
    assert.ok(captured.headers.Authorization.startsWith("Basic "));
    assert.equal(captured.body.fields.project.key, "ENG");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pushToAsana creates Asana tasks", async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url, headers: init?.headers, body: JSON.parse(String(init?.body ?? "{}")) };
    return new Response(JSON.stringify({ data: { gid: "123" } }), { status: 201 });
  };
  try {
    const ok = await pushToAsana({
      meetingId: "m-asana",
      title: "Launch Sync",
      actionItems: [{ owner: "Pat", task: "Update changelog" }],
      asanaAccessToken: "asana_tok",
      asanaProjectGid: "999",
    });
    assert.equal(ok, true);
    assert.equal(captured.url, "https://app.asana.com/api/1.0/tasks");
    assert.equal(captured.headers.Authorization, "Bearer asana_tok");
    assert.deepEqual(captured.body.data.projects, ["999"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pushToSalesforce logs meeting summary as a Task", async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url, headers: init?.headers, body: JSON.parse(String(init?.body ?? "{}")) };
    return new Response(JSON.stringify({ id: "00T1", success: true }), { status: 201 });
  };
  try {
    const ok = await pushToSalesforce({
      meetingId: "m-sf",
      title: "Enterprise Demo",
      summary: "Customer wants SSO",
      decisions: ["Send security packet"],
      salesforceInstanceUrl: "https://acme.my.salesforce.com/",
      salesforceAccessToken: "sf_tok",
    });
    assert.equal(ok, true);
    assert.equal(captured.url, "https://acme.my.salesforce.com/services/data/v60.0/sobjects/Task");
    assert.equal(captured.headers.Authorization, "Bearer sf_tok");
    assert.ok(captured.body.Subject.includes("Enterprise Demo"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pushToPipedrive creates a note with optional deal_id", async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url, body: JSON.parse(String(init?.body ?? "{}")) };
    return new Response(JSON.stringify({ success: true }), { status: 201 });
  };
  try {
    const ok = await pushToPipedrive({
      meetingId: "m-pd",
      title: "Renewal Call",
      summary: "Confirmed 2-year renewal",
      pipedriveApiToken: "pd_tok",
      pipedriveDealId: "42",
    });
    assert.equal(ok, true);
    assert.ok(String(captured.url).includes("https://api.pipedrive.com/v1/notes"));
    assert.equal(captured.body.deal_id, 42);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pushToWebhook signs payload with HMAC-SHA256 when webhookSecret is provided", async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url, headers: init?.headers, rawBody: String(init?.body ?? "") };
    return new Response("ok", { status: 200 });
  };
  try {
    const ok = await pushToWebhook({
      meetingId: "m-wh",
      title: "Zapier Trigger",
      summary: "Done",
      webhookUrl: "https://hooks.zapier.com/hooks/catch/1/2/",
      webhookSecret: "whsec_test",
    });
    assert.equal(ok, true);
    const expectedSig =
      "sha256=" +
      crypto.createHmac("sha256", "whsec_test").update(captured.rawBody).digest("hex");
    assert.equal(captured.headers["X-Motivecho-Signature"], expectedSig);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pushToWebhook rejects localhost, private IP, and non-HTTPS URLs", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response("ok", { status: 200 });
  };
  try {
    assert.equal(
      await pushToWebhook({
        meetingId: "m-ssrf-1",
        title: "Test",
        summary: "Test",
        webhookUrl: "http://hooks.example.com/hook",
      }),
      false
    );
    assert.equal(
      await pushToWebhook({
        meetingId: "m-ssrf-2",
        title: "Test",
        summary: "Test",
        webhookUrl: "https://127.0.0.1/hook",
      }),
      false
    );
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("handleAiComplete dispatches enabled new providers", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  try {
    const result = await handleAiComplete(
      {
        meetingId: "m-all",
        title: "All Hands",
        summary: "Summary",
        actionItems: [{ owner: "Alice", task: "Follow up" }],
      },
      async () => ({
        title: "All Hands",
        webhook: {
          enabled: true,
          webhookUrl: "https://hooks.zapier.com/hooks/catch/1/2/",
          config: { webhookSecret: "sec" },
        },
      })
    );
    assert.equal(result.webhook, true);
    assert.equal(result.linear, false);
    assert.equal(result.jira, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
