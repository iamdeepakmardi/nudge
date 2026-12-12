import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = process.env.JWT_SECRET ?? "test-secret-for-unit-tests";
process.env.ADMIN_EMAILS = "admin@motivecho.ai";
process.env.INTERNAL_SERVICE_SECRET = "internal-test-secret";

const { authMiddleware, requireAdminMiddleware } = await import("../dist/core/middleware/auth.js");
const { createApp } = await import("../dist/core/app.js");
const { BotServiceClient } = await import("../dist/modules/meetings/bot.service.js");

function createMockRes() {
  const res = {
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
  return res;
}

test("authMiddleware rejects missing or invalid Bearer token", () => {
  const req = { headers: {} };
  const res = createMockRes();
  let nextCalled = false;

  authMiddleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test("authMiddleware attaches decoded user on valid JWT", () => {
  const token = jwt.sign(
    { sub: "user-1", email: "user@motivecho.ai", plan: "free" },
    process.env.JWT_SECRET
  );
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = createMockRes();
  let nextCalled = false;

  authMiddleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(req.user.sub, "user-1");
  assert.equal(req.user.email, "user@motivecho.ai");
});

test("requireAdminMiddleware rejects non-admin user with 403", () => {
  const req = { user: { sub: "user-1", email: "regular@motivecho.ai", plan: "pro" } };
  const res = createMockRes();
  let nextCalled = false;

  requireAdminMiddleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test("requireAdminMiddleware allows user with admin role or ADMIN_EMAILS match", () => {
  let nextCalled = false;
  requireAdminMiddleware(
    { user: { sub: "u-admin", email: "other@motivecho.ai", plan: "team", role: "admin" } },
    createMockRes(),
    () => {
      nextCalled = true;
    }
  );
  assert.equal(nextCalled, true);

  nextCalled = false;
  requireAdminMiddleware(
    { user: { sub: "u-email-admin", email: "ADMIN@MOTIVECHO.AI", plan: "team" } },
    createMockRes(),
    () => {
      nextCalled = true;
    }
  );
  assert.equal(nextCalled, true);
});

test("createApp protects /admin/queues with 401 and 403", async () => {
  const noopObs = {
    expressMetricsMiddleware: () => (_req, _res, next) => next(),
    expressMetricsHandler: () => (_req, res) => res.end("ok"),
    expressErrorHandler: () => (err, _req, res, _next) => {
      res.status(500).json({ error: err.message });
    },
  };
  const { app } = createApp(noopObs);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();

  try {
    // Unauthenticated
    const unauthRes = await fetch(`http://127.0.0.1:${port}/admin/queues`);
    assert.equal(unauthRes.status, 401);

    // Non-admin user
    const userToken = jwt.sign(
      { sub: "u-1", email: "user@motivecho.ai", plan: "free" },
      process.env.JWT_SECRET
    );
    const forbiddenRes = await fetch(`http://127.0.0.1:${port}/admin/queues`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(forbiddenRes.status, 403);

    // Admin user (Bull Board not mounted -> 503)
    const adminToken = jwt.sign(
      { sub: "u-2", email: "admin@motivecho.ai", plan: "team" },
      process.env.JWT_SECRET
    );
    const adminRes = await fetch(`http://127.0.0.1:${port}/admin/queues`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminRes.status, 503);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("BotServiceClient sends x-service-token header on requests", async () => {
  const originalFetch = globalThis.fetch;
  const capturedHeaders = [];
  globalThis.fetch = async (_url, init) => {
    capturedHeaders.push(init?.headers ?? {});
    return new Response(JSON.stringify({ session: { status: "joining" } }), { status: 202 });
  };

  try {
    const client = new BotServiceClient("http://bot-service:4003", "secret-xyz");
    await client.joinMeeting({
      meetingId: "11111111-1111-4111-8111-111111111111",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
    });
    await client.leaveMeeting("11111111-1111-4111-8111-111111111111");
    await client.getStatus("11111111-1111-4111-8111-111111111111");

    assert.equal(capturedHeaders.length, 3);
    for (const headers of capturedHeaders) {
      assert.equal(headers["x-service-token"], "secret-xyz");
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
