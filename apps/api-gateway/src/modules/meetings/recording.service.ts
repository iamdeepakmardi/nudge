import { prisma, resolveMeetingAccess } from "@motivecho/db";
import { invalidateMeetingDetailCache } from "../../core/cache.js";
import { AppError } from "../../core/errors.js";
import { storageAdapter } from "../../core/storage.js";
import type { UploadRecordingInput } from "./meetings.schema.js";

export async function getMeetingRecording(userId: string, meetingId: string) {
  const access = await resolveMeetingAccess(userId, meetingId, "viewer");
  if (!access) {
    throw new AppError(404, "Meeting not found");
  }

  const meeting = await prisma.meeting.findUnique({
    where: { id: access.meetingId },
    select: { recordingKey: true, recordingUrl: true },
  });

  if (!meeting?.recordingKey && !meeting?.recordingUrl) {
    throw new AppError(404, "No recording available for this meeting");
  }

  if (meeting.recordingKey) {
    try {
      const stream = await storageAdapter.getObjectStream(meeting.recordingKey);
      return { kind: "stream" as const, ...stream };
    } catch {
      // Fall through to recordingUrl redirect if present
    }
  }

  if (meeting.recordingUrl && meeting.recordingUrl.startsWith("http")) {
    return { kind: "redirect" as const, url: meeting.recordingUrl };
  }

  throw new AppError(404, "Recording object not found in storage");
}

export async function uploadMeetingRecording(
  userId: string,
  meetingId: string,
  input: UploadRecordingInput
) {
  const access = await resolveMeetingAccess(userId, meetingId, "member");
  if (!access) {
    throw new AppError(404, "Meeting not found or insufficient permissions");
  }

  const buffer = Buffer.from(input.audioBase64, "base64");
  const { key, url } = await storageAdapter.uploadAudio(
    access.meetingId,
    buffer,
    input.contentType,
    input.ext
  );

  const meeting = await prisma.meeting.update({
    where: { id: access.meetingId },
    data: { recordingKey: key, recordingUrl: url },
    select: { id: true, recordingKey: true, recordingUrl: true },
  });

  await invalidateMeetingDetailCache(access.meetingId);
  return { meeting };
}
