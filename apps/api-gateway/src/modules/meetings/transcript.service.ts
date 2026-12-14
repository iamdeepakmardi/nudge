import type { Request } from "express";
import { prisma, resolveMeetingAccess } from "@motivecho/db";
import { createLogger } from "@motivecho/observability";
import { invalidateMeetingDetailCache } from "../../core/cache.js";
import { env } from "../../core/env.js";
import { AppError } from "../../core/errors.js";
import { checkUserQuota } from "../billing/billing.service.js";
import { markMeetingFailed, runAiAnalysisAndPersist } from "./ai-analysis.service.js";
import { startMeetingTranscription } from "./meeting-pipeline.service.js";
import { enqueueMeetingAnalysis } from "./meeting.queue.js";
import type { RenameSpeakerInput, UpdateSegmentInput } from "./meetings.schema.js";
import { fetchTranscripts } from "./transcription.service.js";

const logger = createLogger("api-gateway");

function formatMs(ms: number, vtt = false): string {
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const millis = ms % 1000;
  const sep = vtt ? "." : ",";
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}${sep}${String(millis).padStart(3, "0")}`;
}

export async function getTranscript(userId: string, meetingId: string) {
  const access = await resolveMeetingAccess(userId, meetingId, "viewer");
  if (!access) {
    throw new AppError(404, "Meeting not found");
  }

  const pgSegments = await prisma.transcriptSegment.findMany({
    where: { meetingId: access.meetingId },
    orderBy: { startTimeMs: "asc" },
  });

  if (pgSegments.length > 0) {
    return { meetingId: access.meetingId, segments: pgSegments };
  }

  return fetchTranscripts(access.meetingId);
}

export async function updateTranscriptSegment(
  userId: string,
  meetingId: string,
  segmentId: string,
  input: UpdateSegmentInput
) {
  const access = await resolveMeetingAccess(userId, meetingId, "member");
  if (!access) {
    throw new AppError(404, "Meeting not found or insufficient permissions");
  }

  const existing = await prisma.transcriptSegment.findFirst({
    where: { id: segmentId, meetingId: access.meetingId },
  });

  let updated = existing;
  if (existing) {
    updated = await prisma.transcriptSegment.update({
      where: { id: existing.id },
      data: {
        ...(input.text !== undefined ? { text: input.text } : {}),
        ...(input.speaker !== undefined ? { speaker: input.speaker } : {}),
      },
    });
  }

  await fetch(
    `${env.TRANSCRIPTION_SERVICE_URL}/transcripts/${encodeURIComponent(access.meetingId)}/segments/${encodeURIComponent(segmentId)}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...(env.INTERNAL_SERVICE_SECRET
          ? { "x-service-token": env.INTERNAL_SERVICE_SECRET }
          : {}),
      },
      body: JSON.stringify({ text: input.text, speaker: input.speaker }),
      signal: AbortSignal.timeout(10_000),
    }
  ).catch((err) => {
    logger.warn({ err, meetingId: access.meetingId, segmentId }, "failed to sync segment update to transcription-service");
  });

  await invalidateMeetingDetailCache(access.meetingId);
  return {
    segment: updated ?? {
      id: segmentId,
      meetingId: access.meetingId,
      text: input.text,
      speaker: input.speaker,
    },
  };
}

export async function renameSpeaker(
  userId: string,
  meetingId: string,
  input: RenameSpeakerInput
) {
  const access = await resolveMeetingAccess(userId, meetingId, "member");
  if (!access) {
    throw new AppError(404, "Meeting not found or insufficient permissions");
  }

  await prisma.$transaction([
    prisma.transcriptSegment.updateMany({
      where: { meetingId: access.meetingId, speaker: input.oldSpeaker },
      data: { speaker: input.newSpeaker },
    }),
    prisma.participant.updateMany({
      where: { meetingId: access.meetingId, name: input.oldSpeaker },
      data: { name: input.newSpeaker },
    }),
  ]);

  await fetch(
    `${env.TRANSCRIPTION_SERVICE_URL}/transcripts/${encodeURIComponent(access.meetingId)}/speakers/rename`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.INTERNAL_SERVICE_SECRET
          ? { "x-service-token": env.INTERNAL_SERVICE_SECRET }
          : {}),
      },
      body: JSON.stringify({ oldSpeaker: input.oldSpeaker, newSpeaker: input.newSpeaker }),
      signal: AbortSignal.timeout(10_000),
    }
  ).catch((err) => {
    logger.warn({ err, meetingId: access.meetingId }, "failed to sync speaker rename to transcription-service");
  });

  await invalidateMeetingDetailCache(access.meetingId);
  return { updated: true, oldSpeaker: input.oldSpeaker, newSpeaker: input.newSpeaker };
}

export async function exportTranscript(userId: string, meetingId: string, rawFormat: string) {
  const access = await resolveMeetingAccess(userId, meetingId, "viewer");
  if (!access) {
    throw new AppError(404, "Meeting not found");
  }

  const format = rawFormat.toLowerCase();
  const [meeting, pgSegments] = await Promise.all([
    prisma.meeting.findUnique({
      where: { id: access.meetingId },
      select: { title: true },
    }),
    prisma.transcriptSegment.findMany({
      where: { meetingId: access.meetingId },
      orderBy: { startTimeMs: "asc" },
    }),
  ]);

  const segments =
    pgSegments.length > 0 ? pgSegments : (await fetchTranscripts(access.meetingId)).segments;
  const safeTitle = (meeting?.title ?? "transcript").replace(/[^a-z0-9-_]+/gi, "_");

  if (format === "json") {
    return {
      filename: `${safeTitle}.json`,
      contentType: "application/json",
      isJson: true as const,
      payload: { meetingId: access.meetingId, title: meeting?.title, segments },
    };
  }

  if (format === "srt") {
    const body = segments
      .map(
        (s, idx) =>
          `${idx + 1}\n${formatMs(s.startTimeMs)} --> ${formatMs(s.endTimeMs)}\n${s.speaker}: ${s.text}\n`
      )
      .join("\n");
    return {
      filename: `${safeTitle}.srt`,
      contentType: "application/x-subrip",
      isJson: false as const,
      body,
    };
  }

  if (format === "vtt") {
    const body =
      "WEBVTT\n\n" +
      segments
        .map(
          (s) =>
            `${formatMs(s.startTimeMs, true)} --> ${formatMs(s.endTimeMs, true)}\n<v ${s.speaker}>${s.text}\n`
        )
        .join("\n");
    return {
      filename: `${safeTitle}.vtt`,
      contentType: "text/vtt",
      isJson: false as const,
      body,
    };
  }

  const body = segments
    .map((s) => `[${formatMs(s.startTimeMs, true)}] ${s.speaker}: ${s.text}`)
    .join("\n");
  return {
    filename: `${safeTitle}.txt`,
    contentType: "text/plain; charset=utf-8",
    isJson: false as const,
    body,
  };
}

export async function triggerTranscription(userId: string, meetingId: string, req: Request) {
  const access = await resolveMeetingAccess(userId, meetingId, "member");
  if (!access) {
    throw new AppError(404, "Meeting not found or insufficient permissions");
  }

  const meeting = await prisma.meeting.findUnique({
    where: { id: access.meetingId },
    select: { id: true, meetingUrl: true, startedAt: true },
  });
  if (!meeting) {
    throw new AppError(404, "Meeting not found");
  }

  const quota = await checkUserQuota(userId);
  if (!quota.allowed) {
    throw new AppError(402, quota.reason ?? "Quota exceeded", "QUOTA_EXCEEDED", {
      usage: quota.usage,
    });
  }

  return startMeetingTranscription(meeting, req);
}

export async function analyzeMeeting(
  userId: string,
  meetingId: string,
  templateKey?: string
) {
  const access = await resolveMeetingAccess(userId, meetingId, "member");
  if (!access) {
    throw new AppError(404, "Meeting not found or insufficient permissions");
  }

  const pgSegments = await prisma.transcriptSegment.findMany({
    where: { meetingId: access.meetingId },
    orderBy: { startTimeMs: "asc" },
  });

  const segments =
    pgSegments.length > 0
      ? pgSegments.map((s) => ({
          id: s.id,
          meetingId: s.meetingId,
          speaker: s.speaker,
          text: s.text,
          startTimeMs: s.startTimeMs,
          endTimeMs: s.endTimeMs,
          confidence: s.confidence,
          isFinal: s.isFinal,
        }))
      : (await fetchTranscripts(access.meetingId)).segments;

  if (segments.length === 0) {
    throw new AppError(400, "No transcript segments available to analyze");
  }

  const meeting = await prisma.meeting.update({
    where: { id: access.meetingId },
    data: {
      status: "processing",
      ...(templateKey ? { templateKey } : {}),
    },
    include: {
      participants: true,
      actionItems: {
        include: { assignee: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  await invalidateMeetingDetailCache(access.meetingId);

  let mode: "bullmq" | "async-fallback" = "bullmq";
  const enqueued = await enqueueMeetingAnalysis({ meetingId: access.meetingId, segments });
  if (!enqueued) {
    mode = "async-fallback";
    void runAiAnalysisAndPersist({ meetingId: access.meetingId, segments }).catch(async () => {
      await markMeetingFailed(access.meetingId).catch(() => {});
    });
  }

  return { meeting, mode };
}
