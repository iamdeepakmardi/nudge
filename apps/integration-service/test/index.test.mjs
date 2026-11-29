import test from "node:test";
import assert from "node:assert/strict";
import { pushToSlack, pushToNotion } from "../dist/index.js";

test("pushToSlack returns false when no webhook is configured", async () => {
  const ok = await pushToSlack({ meetingId: "m-1", summary: "Test" });
  assert.equal(ok, false);
});

test("pushToNotion returns false when Notion env vars are unset", async () => {
  const ok = await pushToNotion({ meetingId: "m-1", summary: "Test" });
  assert.equal(ok, false);
});
