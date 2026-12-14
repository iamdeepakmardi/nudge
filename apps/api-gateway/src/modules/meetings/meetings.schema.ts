import { z } from "zod";
import { MeetingStatusSchema } from "@motivecho/types";

export const CreateMeetingSchema = z.object({
  title: z.string().min(1, "Title is required"),
  meetingUrl: z.url("Valid meeting URL is required"),
  workspaceId: z.uuid().optional(),
  language: z.string().trim().min(2).max(16).optional(),
  outputLanguage: z.string().trim().min(2).max(16).nullable().optional(),
});

export const UpdateMeetingSchema = z.object({
  title: z.string().min(1).optional(),
  meetingUrl: z.url().optional(),
  status: MeetingStatusSchema.optional(),
  language: z.string().trim().min(2).max(16).optional(),
  outputLanguage: z.string().trim().min(2).max(16).nullable().optional(),
});

export const MeetingQASchema = z.object({
  question: z.string().trim().min(2, "Question is required").max(1000),
});

export const TranslateMeetingSchema = z.object({
  targetLanguage: z.string().trim().min(2, "Target language is required").max(16),
});

export const BotJoinBodySchema = z.object({
  botName: z.string().min(1).optional(),
  consentMessage: z.string().max(500).optional(),
});

export const UploadRecordingSchema = z.object({
  audioBase64: z.string().min(1),
  contentType: z.string().default("audio/webm"),
  ext: z.enum(["webm", "mp3", "mp4", "wav", "m4a", "ogg"]).default("webm"),
});

export const UpdateSegmentSchema = z.object({
  text: z.string().min(1).optional(),
  speaker: z.string().min(1).optional(),
});

export const RenameSpeakerSchema = z.object({
  oldSpeaker: z.string().min(1),
  newSpeaker: z.string().min(1),
});

export const CreateActionItemSchema = z.object({
  task: z.string().min(1, "Task is required"),
  ownerName: z.string().min(1).default("Unassigned"),
  deadline: z.string().optional(),
  assigneeId: z.uuid().nullable().optional(),
});

export const UpdateActionItemSchema = z.object({
  done: z.boolean().optional(),
  task: z.string().min(1).optional(),
  ownerName: z.string().min(1).optional(),
  deadline: z.string().nullable().optional(),
  assigneeId: z.uuid().nullable().optional(),
});

export type CreateMeetingInput = z.infer<typeof CreateMeetingSchema>;
export type UpdateMeetingInput = z.infer<typeof UpdateMeetingSchema>;
export type MeetingQAInput = z.infer<typeof MeetingQASchema>;
export type TranslateMeetingInput = z.infer<typeof TranslateMeetingSchema>;
export type BotJoinBodyInput = z.infer<typeof BotJoinBodySchema>;
export type UploadRecordingInput = z.infer<typeof UploadRecordingSchema>;
export type UpdateSegmentInput = z.infer<typeof UpdateSegmentSchema>;
export type RenameSpeakerInput = z.infer<typeof RenameSpeakerSchema>;
export type CreateActionItemInput = z.infer<typeof CreateActionItemSchema>;
export type UpdateActionItemInput = z.infer<typeof UpdateActionItemSchema>;
