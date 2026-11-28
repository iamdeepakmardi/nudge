import { z } from "zod";

export const MeetingStatusSchema = z.enum([
  "scheduled",
  "recording",
  "processing",
  "completed",
  "failed",
]);

// Zod v4 uses top-level format validators (z.uuid, z.email, z.iso.datetime)
// instead of chained z.string().uuid() for better tree-shaking.
export const UserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  name: z.string().min(1),
  plan: z.enum(["free", "pro", "team"]),
  createdAt: z.iso.datetime(),
});

export const MeetingSchema = z.object({
  id: z.uuid(),
  workspaceId: z.uuid(),
  title: z.string().min(1),
  meetingUrl: z.url(),
  status: MeetingStatusSchema,
  startedAt: z.iso.datetime().optional(),
  endedAt: z.iso.datetime().optional(),
});

export const TranscriptSegmentSchema = z.object({
  id: z.uuid(),
  meetingId: z.uuid(),
  speaker: z.string(),
  text: z.string(),
  startTimeMs: z.number().nonnegative(),
  endTimeMs: z.number().nonnegative(),
  confidence: z.number().min(0).max(1),
  isFinal: z.boolean(),
});

// Discriminated union on "type": lets TypeScript narrow event.payload
// automatically when you switch/check on event.type.
export const NATSEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("meeting.started"),
    payload: z.object({ meetingId: z.uuid(), meetingUrl: z.url() }),
  }),
  z.object({
    type: z.literal("transcript.chunk"),
    payload: TranscriptSegmentSchema,
  }),
  z.object({
    type: z.literal("ai.complete"),
    payload: z.object({ meetingId: z.uuid() }),
  }),
]);

// z.infer derives the TypeScript type directly from the runtime Zod schema,
// keeping compile-time types and runtime validation in sync.
export type User = z.infer<typeof UserSchema>;

export type Meeting = z.infer<typeof MeetingSchema>;

export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>;

export type NATSEvent = z.infer<typeof NATSEventSchema>;
