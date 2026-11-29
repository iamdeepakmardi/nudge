import test from "node:test";
import assert from "node:assert/strict";

test("env loads with JWT_SECRET set", async () => {
  process.env.JWT_SECRET = "test-secret";
  const { env } = await import("../dist/lib/env.js");
  assert.equal(env.JWT_SECRET, "test-secret");
  assert.equal(env.PORT, 4000);
});
