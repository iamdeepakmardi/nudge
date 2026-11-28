import { z } from "zod";
export declare const UserSchema: z.ZodObject<{
    id: z.ZodUUID;
    email: z.ZodEmail;
    name: z.ZodString;
    plan: z.ZodEnum<{
        free: "free";
        pro: "pro";
        team: "team";
    }>;
    createdAt: z.ZodISODateTime;
}, z.core.$strip>;
export type User = z.infer<typeof UserSchema>;
export declare const MeetingStatusSchema: z.ZodEnum<{
    completed: "completed";
    failed: "failed";
    processing: "processing";
    recording: "recording";
    scheduled: "scheduled";
}>;
export declare const MeetingSchema: z.ZodObject<{
    id: z.ZodUUID;
    workspaceId: z.ZodUUID;
    title: z.ZodString;
    meetingUrl: z.ZodURL;
    status: z.ZodEnum<{
        completed: "completed";
        failed: "failed";
        processing: "processing";
        recording: "recording";
        scheduled: "scheduled";
    }>;
    startedAt: z.ZodOptional<z.ZodISODateTime>;
    endedAt: z.ZodOptional<z.ZodISODateTime>;
}, z.core.$strip>;
export type Meeting = z.infer<typeof MeetingSchema>;
export declare const TranscriptSegmentSchema: z.ZodObject<{
    id: z.ZodUUID;
    meetingId: z.ZodUUID;
    speaker: z.ZodString;
    text: z.ZodString;
    startTimeMs: z.ZodNumber;
    endTimeMs: z.ZodNumber;
    confidence: z.ZodNumber;
    isFinal: z.ZodBoolean;
}, z.core.$strip>;
export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>;
export declare const NATSEventSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    type: z.ZodLiteral<"meeting.started">;
    payload: z.ZodObject<{
        meetingId: z.ZodUUID;
        meetingUrl: z.ZodURL;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"transcript.chunk">;
    payload: z.ZodObject<{
        id: z.ZodUUID;
        meetingId: z.ZodUUID;
        speaker: z.ZodString;
        text: z.ZodString;
        startTimeMs: z.ZodNumber;
        endTimeMs: z.ZodNumber;
        confidence: z.ZodNumber;
        isFinal: z.ZodBoolean;
    }, z.core.$strip>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"ai.complete">;
    payload: z.ZodObject<{
        meetingId: z.ZodUUID;
    }, z.core.$strip>;
}, z.core.$strip>], "type">;
export type NATSEvent = z.infer<typeof NATSEventSchema>;
//# sourceMappingURL=index.d.ts.map