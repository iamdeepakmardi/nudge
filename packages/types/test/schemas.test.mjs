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

test("NATSEventSchema validates auth.email_verification, workspace.invite, and action_item.assigned", () => {
  assert.equal(
    NATSEventSchema.safeParse({
      type: "auth.email_verification",
      payload: {
        userId: "550e8400-e29b-41d4-a716-446655440001",
        email: "user@example.com",
        verificationToken: "tok_123",
        expiresAt: "2026-12-10T19:00:00.000Z",
      },
    }).success,
    true
  );

  assert.equal(
    NATSEventSchema.safeParse({
      type: "workspace.invite",
      payload: {
        workspaceId: "550e8400-e29b-41d4-a716-446655440002",
        workspaceName: "Acme",
        email: "invitee@example.com",
        role: "member",
        inviterName: "Alice",
        inviteToken: "inv_123",
        expiresAt: "2026-12-17T19:00:00.000Z",
      },
    }).success,
    true
  );

  assert.equal(
    NATSEventSchema.safeParse({
      type: "action_item.assigned",
      payload: {
        actionItemId: "550e8400-e29b-41d4-a716-446655440003",
        meetingId: "550e8400-e29b-41d4-a716-446655440004",
        meetingTitle: "Sprint Sync",
        task: "Ship audit fixes",
        assigneeEmail: "dev@example.com",
        assigneeName: "Bob",
        assignedBy: "Alice",
      },
    }).success,
    true
  );
});
