import test from "node:test";
import assert from "node:assert/strict";
import { NATSEventSchema, TranscriptSegmentSchema } from "../dist/index.js";

test("TranscriptSegmentSchema validates valid segment", () => {
  const res = TranscriptSegmentSchema.safeParse({
    id: "550e8400-e29b-41d4-a716-446655440000",
    meetingId: "550e8400-e29b-41d4-a716-446655440001",
    speaker: "Speaker 0",
    text: "Hello world",
    startTimeMs: 0,
    endTimeMs: 1200,
    confidence: 0.95,
    isFinal: true,
  });
  assert.equal(res.success, true);
});

test("NATSEventSchema validates ai.complete", () => {
  const res = NATSEventSchema.safeParse({
    type: "ai.complete",
    payload: { meetingId: "550e8400-e29b-41d4-a716-446655440001" },
  });
  assert.equal(res.success, true);
});
