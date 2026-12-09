import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

process.env.NODE_ENV = "test";
process.env.RECALL_API_KEY = process.env.RECALL_API_KEY ?? "test-recall-key";

const { app, requireServiceAuth } = await import("../dist/index.js");

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test("requireServiceAuth rejects missing or invalid x-service-token when secret is set", () => {
  const prevSecret = process.env.INTERNAL_SERVICE_SECRET;
  process.env.INTERNAL_SERVICE_SECRET = "super-secret-token";

  try {
    const resMissing = createMockRes();
    let nextCalled = false;
    requireServiceAuth({ headers: {} }, resMissing, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(resMissing.statusCode, 401);

    const resWrong = createMockRes();
    requireServiceAuth({ headers: { "x-service-token": "wrong" } }, resWrong, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(resWrong.statusCode, 401);

    const resValid = createMockRes();
    requireServiceAuth(
      { headers: { "x-service-token": "super-secret-token" } },
      resValid,
      () => {
        nextCalled = true;
      }
    );
    assert.equal(nextCalled, true);
  } finally {
    if (prevSecret === undefined) delete process.env.INTERNAL_SERVICE_SECRET;
    else process.env.INTERNAL_SERVICE_SECRET = prevSecret;
  }
});

test("requireServiceAuth fails closed in production when secret is unset", () => {
  const prevSecret = process.env.INTERNAL_SERVICE_SECRET;
  const prevEnv = process.env.NODE_ENV;
  delete process.env.INTERNAL_SERVICE_SECRET;
  process.env.NODE_ENV = "production";

  try {
    const res = createMockRes();
    let nextCalled = false;
    requireServiceAuth({ headers: {} }, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 503);
  } finally {
    if (prevSecret === undefined) delete process.env.INTERNAL_SERVICE_SECRET;
    else process.env.INTERNAL_SERVICE_SECRET = prevSecret;
    process.env.NODE_ENV = prevEnv;
  }
});

test("POST /webhooks/recall rejects unsigned requests in production when secret is unset", async () => {
  const prevSecret = process.env.RECALL_WEBHOOK_SECRET;
  const prevEnv = process.env.NODE_ENV;
  delete process.env.RECALL_WEBHOOK_SECRET;
  process.env.NODE_ENV = "production";

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/webhooks/recall`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "bot.status_change" }),
    });
    assert.equal(res.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevSecret === undefined) delete process.env.RECALL_WEBHOOK_SECRET;
    else process.env.RECALL_WEBHOOK_SECRET = prevSecret;
    process.env.NODE_ENV = prevEnv;
  }
});
