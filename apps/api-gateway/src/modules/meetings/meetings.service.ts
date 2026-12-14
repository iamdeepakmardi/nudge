import { prisma, resolveMeetingAccess, resolveWorkspaceAccess } from "@motivecho/db";
import {
  getCachedMeetingDetail,
  invalidateMeetingDetailCache,
  setCachedMeetingDetail,
} from "../../core/cache.js";
import { env } from "../../core/env.js";
import { AppError } from "../../core/errors.js";
import { storageAdapter } from "../../core/storage.js";
import { checkUserQuota } from "../billing/billing.service.js";
import * as repo from "./meetings.repo.js";
import type {
  CreateMeetingInput,
  MeetingQAInput,
  TranslateMeetingInput,
  UpdateMeetingInput,
} from "./meetings.schema.js";

export async function listMeetings(params: {
  userId: string;
  q: string;
  status: string;
  workspaceId?: string | undefined;
  page: number;
  limit: number;
}) {
  return repo.listMeetingsForUser(params);
}

export async function searchMeetings(params: {
  userId: string;
  q: string;
  status: string;
  workspaceId?: string | null;
}) {
  if (!params.q) {
    return { meetings: [] };
  }
  const meetings = await repo.searchMeetingsFullText(params);
  return { meetings };
}

export async function getMeetingDetail(userId: string, meetingId: string) {
  const access = await resolveMeetingAccess(userId, meetingId, "viewer");
  if (!access) {
    throw new AppError(404, "Meeting not found");
  }

  const cached = await getCachedMeetingDetail<
    Record<string, unknown> & { seriesId?: string | null }
  >(access.meetingId);
  if (cached) {
    if (cached.seriesId) {
      const seriesCtx = await repo.fetchSeriesContext(cached.seriesId, access.meetingId);
      return { meeting: cached, role: access.role, ...seriesCtx };
    }
    return { meeting: cached, role: access.role };
  }

  const meeting = await repo.findMeetingDetail(access.meetingId);
  if (meeting?.status === "completed") {
    await setCachedMeetingDetail(access.meetingId, meeting);
  }

  if (meeting?.seriesId) {
    const seriesCtx = await repo.fetchSeriesContext(meeting.seriesId, access.meetingId);
    return { meeting, role: access.role, ...seriesCtx };
  }

  return { meeting, role: access.role };
}

export async function updateMeeting(
  userId: string,
  meetingId: string,
  input: UpdateMeetingInput
) {
  const access = await resolveMeetingAccess(userId, meetingId, "admin");
  if (!access) {
    const canView = await resolveMeetingAccess(userId, meetingId, "viewer");
    throw new AppError(
      canView ? 403 : 404,
      canView ? "Admin or owner permission required" : "Meeting not found"
    );
  }

  const meeting = await repo.updateMeetingById(access.meetingId, input);
  await invalidateMeetingDetailCache(access.meetingId);
  return { meeting };
}

export async function deleteMeeting(userId: string, meetingId: string) {
  const access = await resolveMeetingAccess(userId, meetingId, "admin");
  if (!access) {
    const canView = await resolveMeetingAccess(userId, meetingId, "viewer");
    throw new AppError(
      canView ? 403 : 404,
      canView ? "Admin or owner permission required" : "Meeting not found"
    );
  }

  const existing = await repo.findMeetingRecordingKey(access.meetingId);
  await repo.deleteMeetingById(access.meetingId);
  await invalidateMeetingDetailCache(access.meetingId);

  if (existing?.recordingKey) {
    await storageAdapter.deleteObject(existing.recordingKey).catch(() => {});
  }

  return { deleted: true, id: access.meetingId };
}

export async function createMeeting(userId: string, input: CreateMeetingInput) {
  const access = await resolveWorkspaceAccess(userId, input.workspaceId, "member");
  if (!access) {
    throw new AppError(403, "Workspace not found or insufficient permissions");
  }

  const quota = await checkUserQuota(userId, { requireMeetingSlot: true });
  if (!quota.allowed) {
    throw new AppError(402, quota.reason ?? "Quota exceeded", "QUOTA_EXCEEDED", {
      usage: quota.usage,
    });
  }

  const meeting = await repo.createMeetingRecord(access.workspaceId, input);
  return { meeting };
}

export async function askMeetingQuestion(
  userId: string,
  meetingId: string,
  input: MeetingQAInput
) {
  const access = await resolveMeetingAccess(userId, meetingId, "viewer");
  if (!access) {
    throw new AppError(404, "Meeting not found");
  }

  const segments = await repo.findRankedSegmentsForQA(access.meetingId, input.question);

  let aiResp: Response;
  try {
    aiResp = await fetch(`${env.AI_SERVICE_URL}/qa`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.INTERNAL_SERVICE_SECRET
          ? { "x-service-token": env.INTERNAL_SERVICE_SECRET }
          : {}),
      },
      body: JSON.stringify({
        meeting_id: access.meetingId,
        question: input.question,
        segments,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new AppError(502, "AI Q&A service unavailable");
  }

  if (!aiResp.ok) {
    throw new AppError(502, "AI Q&A service unavailable");
  }

  return (await aiResp.json()) as {
    answer: string;
    citations: Array<{ speaker: string; text: string; startTimeMs: number }>;
  };
}

export async function translateMeeting(
  userId: string,
  meetingId: string,
  input: TranslateMeetingInput
) {
  const access = await resolveMeetingAccess(userId, meetingId, "viewer");
  if (!access) {
    throw new AppError(404, "Meeting not found");
  }

  const meeting = await repo.findMeetingDetail(access.meetingId);
  if (!meeting) {
    throw new AppError(404, "Meeting not found");
  }

  const segments = await prisma.transcriptSegment.findMany({
    where: { meetingId: access.meetingId },
    orderBy: { startTimeMs: "asc" },
    select: { id: true, speaker: true, text: true, startTimeMs: true },
  });

  const summaryLines = (meeting.aiSummary ?? "")
    .split("\n")
    .map((line) => line.replace(/^•\s*/, "").trim())
    .filter(Boolean);

  let aiResp: Response;
  try {
    aiResp = await fetch(`${env.AI_SERVICE_URL}/translate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.INTERNAL_SERVICE_SECRET
          ? { "x-service-token": env.INTERNAL_SERVICE_SECRET }
          : {}),
      },
      body: JSON.stringify({
        meeting_id: access.meetingId,
        target_language: input.targetLanguage,
        summary: summaryLines,
        decisions: meeting.decisions ?? [],
        action_items: (meeting.actionItems ?? []).map((a) => ({
          owner: a.ownerName,
          task: a.task,
          deadline: a.deadline ?? "",
        })),
        segments,
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new AppError(502, "AI translation service unavailable");
  }

  if (!aiResp.ok) {
    throw new AppError(502, `AI translation failed (${aiResp.status})`);
  }

  return aiResp.json();
}
