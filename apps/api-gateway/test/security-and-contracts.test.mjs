import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-for-unit-tests";

const {
  validateWebhookUrl,
  safeDecryptSecret,
  maskIntegrationRecord,
} = await import("../dist/modules/integrations/integrations.service.js");
const { shouldExposeDevTokens } = await import("../dist/modules/auth/auth.service.js");
const { encryptToken } = await import("../dist/core/crypto.js");

test("validateWebhookUrl rejects non-HTTPS and private/loopback/metadata URLs", () => {
  const rejected = [
    "http://hooks.slack.com/services/T/B/X",
    "https://localhost:4000/hook",
    "https://127.0.0.1/hook",
    "https://169.254.169.254/latest/meta-data/",
    "https://10.0.0.5/internal",
    "https://172.16.0.1/internal",
    "https://192.168.1.10/internal",
    "https://[::1]/hook",
    "https://metadata.google.internal/computeMetadata/v1/",
    "not-a-url",
  ];
  for (const url of rejected) {
    assert.throws(() => validateWebhookUrl(url), { statusCode: 400 }, `Should reject ${url}`);
  }

  assert.equal(
    validateWebhookUrl("https://hooks.slack.com/services/T00/B00/XXX"),
    "https://hooks.slack.com/services/T00/B00/XXX"
  );
});

test("safeDecryptSecret returns null on corrupted v1 ciphertext instead of throwing", () => {
  assert.equal(safeDecryptSecret("v1:bad:bad:bad"), null);
  assert.equal(safeDecryptSecret(null), null);
  const encrypted = encryptToken("https://hooks.slack.com/services/T/B/X");
  assert.equal(safeDecryptSecret(encrypted), "https://hooks.slack.com/services/T/B/X");
});

test("maskIntegrationRecord decrypts without leaking v1 ciphertext", () => {
  const encrypted = encryptToken("https://hooks.slack.com/services/T/B/X");
  const out = maskIntegrationRecord({
    id: "int-1",
    workspaceId: "ws-1",
    provider: "slack",
    enabled: true,
    webhookUrl: encrypted,
    config: null,
    lastTestedAt: null,
    lastTestStatus: "ok",
  });
  assert.equal(out.webhookUrl, "https://hooks.slack.com/services/T/B/X");
});

test("shouldExposeDevTokens requires explicit EXPOSE_DEV_TOKENS=true in development or test", () => {
  const prevEnv = process.env.NODE_ENV;
  const prevFlag = process.env.EXPOSE_DEV_TOKENS;
  try {
    process.env.NODE_ENV = "staging";
    process.env.EXPOSE_DEV_TOKENS = "true";
    assert.equal(shouldExposeDevTokens(), false);

    delete process.env.NODE_ENV;
    process.env.EXPOSE_DEV_TOKENS = "true";
    assert.equal(shouldExposeDevTokens(), false);

    process.env.NODE_ENV = "test";
    delete process.env.EXPOSE_DEV_TOKENS;
    assert.equal(shouldExposeDevTokens(), false);

    process.env.NODE_ENV = "test";
    process.env.EXPOSE_DEV_TOKENS = "true";
    assert.equal(shouldExposeDevTokens(), true);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevFlag === undefined) delete process.env.EXPOSE_DEV_TOKENS;
    else process.env.EXPOSE_DEV_TOKENS = prevFlag;
  }
});
