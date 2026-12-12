import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-for-unit-tests";

const { UploadRecordingSchema } = await import("../dist/modules/meetings/meetings.schema.js");
const { validateWebhookUrl } = await import("../dist/modules/integrations/integrations.service.js");
const { createAuthRateLimitMiddleware } = await import("../dist/core/middleware/rate-limit.js");
const { BotServiceClient } = await import("../dist/modules/meetings/bot.service.js");

test("UploadRecordingSchema restricts ext to safe audio/video extensions", () => {
  const ok = UploadRecordingSchema.safeParse({
    audioBase64: "AAAA",
    contentType: "audio/webm",
    ext: "mp3",
  });
  assert.equal(ok.success, true);

  for (const badExt of ["../../etc/passwd", "exe", "js", "sh"]) {
    const bad = UploadRecordingSchema.safeParse({
      audioBase64: "AAAA",
      contentType: "audio/webm",
      ext: badExt,
    });
    assert.equal(bad.success, false, `Should reject ext=${badExt}`);
  }
});

test("validateWebhookUrl rejects v1: prefixed non-URLs", () => {
  assert.throws(() => validateWebhookUrl("v1:not-a-valid-webhook"), { statusCode: 400 });
});

test("createAuthRateLimitMiddleware returns a middleware function", () => {
  const mw = createAuthRateLimitMiddleware();
  assert.equal(typeof mw, "function");
});

test("BotServiceClient.getStatus wraps network errors as BotServiceError 502", async () => {
  const client = new BotServiceClient("http://127.0.0.1:1", "secret");
  await assert.rejects(() => client.getStatus("meeting-1"), {
    statusCode: 502,
    message: "Bot service unavailable",
  });
});
