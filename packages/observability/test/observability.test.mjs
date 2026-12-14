import test from "node:test";
import assert from "node:assert/strict";

const { createLogger, initObservability } = await import("../dist/index.js");

test("createLogger returns a Pino logger with standard level methods", () => {
  const logger = createLogger("test-service");
  assert.equal(typeof logger.info, "function");
  assert.equal(typeof logger.warn, "function");
  assert.equal(typeof logger.error, "function");
});

test("initObservability tracks events, errors, and serves Prometheus metrics", async () => {
  const obs = initObservability({
    serviceName: "obs-test",
    collectDefaultMetrics: false,
  });

  obs.recordEvent("ai.complete", "ok");
  obs.captureError(new Error("boom"), { meetingId: "m-1" });

  let statusCode = 0;
  let contentType = "";
  let body = "";
  const handler = obs.expressMetricsHandler();
  await handler(
    {},
    {
      set(field, value) {
        if (field.toLowerCase() === "content-type") contentType = value;
      },
      end(chunk) {
        statusCode = 200;
        body = String(chunk ?? "");
      },
    }
  );

  assert.equal(statusCode, 200);
  assert.ok(contentType.includes("text/plain"));
  assert.ok(body.includes("obs-test"));
});
