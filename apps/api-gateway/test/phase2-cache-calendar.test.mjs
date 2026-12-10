import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-for-unit-tests";

const { signOAuthState, verifyOAuthState } = await import("../dist/core/crypto.js");
const { parseStatusFilter } = await import("../dist/modules/meetings/meetings.repo.js");

test("signOAuthState encrypts codeVerifier so JWT payload does not contain plaintext", () => {
  const verifier = "super-secret-pkce-verifier-1234567890";
  const token = signOAuthState({ sub: "user-1", codeVerifier: verifier });
  const [, payloadB64] = token.split(".");
  const decodedJson = Buffer.from(payloadB64, "base64url").toString("utf8");
  assert.equal(decodedJson.includes(verifier), false, "codeVerifier must not appear in plaintext JWT");

  const verified = verifyOAuthState(token);
  assert.equal(verified.sub, "user-1");
  assert.equal(verified.codeVerifier, verifier);
});

test("parseStatusFilter rejects invalid meeting status values with 400 AppError", () => {
  assert.equal(parseStatusFilter("all"), "all");
  assert.equal(parseStatusFilter("completed"), "completed");
  assert.throws(() => parseStatusFilter("invalid_status"), { statusCode: 400 });
});
