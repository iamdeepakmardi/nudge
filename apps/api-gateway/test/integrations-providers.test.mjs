import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET ?? "test-secret-key-at-least-32-chars!!";
process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://user:pass@localhost:5432/test";

const { testConfiguredProvider } = await import(
  "../dist/modules/integrations/integrations.service.js"
);

test("testConfiguredProvider verifies Linear, Jira, Asana, Salesforce, Pipedrive, and Webhook", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", headers: init?.headers });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  try {
    const linear = await testConfiguredProvider("linear", { linearApiKey: "lin_1" }, null);
    assert.equal(linear.ok, true);

    const jira = await testConfiguredProvider(
      "jira",
      { jiraBaseUrl: "https://acme.atlassian.net", jiraEmail: "a@b.com", jiraApiToken: "tok" },
      null
    );
    assert.equal(jira.ok, true);

    const asana = await testConfiguredProvider("asana", { asanaAccessToken: "as_1" }, null);
    assert.equal(asana.ok, true);

    const sf = await testConfiguredProvider(
      "salesforce",
      { salesforceInstanceUrl: "https://acme.my.salesforce.com", salesforceAccessToken: "sf_1" },
      null
    );
    assert.equal(sf.ok, true);

    const pd = await testConfiguredProvider("pipedrive", { pipedriveApiToken: "pd_1" }, null);
    assert.equal(pd.ok, true);

    const wh = await testConfiguredProvider(
      "webhook",
      { webhookSecret: "sec" },
      "https://hooks.zapier.com/hooks/catch/1/2/"
    );
    assert.equal(wh.ok, true);
    assert.equal(calls.length, 6);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
