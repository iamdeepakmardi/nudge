import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET ?? "test-secret-key-at-least-32-chars!!";
process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://user:pass@localhost:5432/test";

const { CreateMeetingSchema, TranslateMeetingSchema } = await import(
  "../dist/modules/meetings/meetings.schema.js"
);

test("CreateMeetingSchema accepts language and outputLanguage", () => {
  const valid = CreateMeetingSchema.safeParse({
    title: "Global Sync",
    meetingUrl: "https://meet.google.com/abc-defg-hij",
    language: "es",
    outputLanguage: "en",
  });
  assert.equal(valid.success, true);

  const defaults = CreateMeetingSchema.safeParse({
    title: "Default Sync",
    meetingUrl: "https://meet.google.com/abc-defg-hij",
  });
  assert.equal(defaults.success, true);
});

test("TranslateMeetingSchema validates targetLanguage", () => {
  assert.equal(TranslateMeetingSchema.safeParse({ targetLanguage: "fr" }).success, true);
  assert.equal(TranslateMeetingSchema.safeParse({ targetLanguage: "" }).success, false);
});
