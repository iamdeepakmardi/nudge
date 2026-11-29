import test from "node:test";
import assert from "node:assert/strict";
import { dispatchDigest } from "../dist/index.js";

test("dispatchDigest returns false flags when email/slack env vars are unset", async () => {
  const result = await dispatchDigest({ meetingId: "m-1", summary: "Digest" });
  assert.deepEqual(result, { emailSent: false, slackSent: false });
});
