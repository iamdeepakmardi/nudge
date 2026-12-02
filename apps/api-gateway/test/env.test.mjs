import test from "node:test";
import assert from "node:assert/strict";

test("env loads with JWT_SECRET set", async () => {
  process.env.JWT_SECRET = "test-secret";
  const { env } = await import("../dist/core/env.js");
  assert.equal(env.JWT_SECRET, "test-secret");
  assert.equal(env.PORT, 4000);
});

test("AppError preserves statusCode, code, and extra fields", async () => {
  const { AppError } = await import("../dist/core/errors.js");
  const err = new AppError(402, "Quota exceeded", "QUOTA_EXCEEDED", { usage: { plan: "free" } });
  assert.equal(err.statusCode, 402);
  assert.equal(err.message, "Quota exceeded");
  assert.equal(err.code, "QUOTA_EXCEEDED");
  assert.deepEqual(err.extra, { usage: { plan: "free" } });
});
