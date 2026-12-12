import { prisma, resolveMeetingAccess, resolveWorkspaceAccess } from "@motivecho/db";
import { invalidateMeetingDetailCache } from "../../core/cache.js";
import { AppError } from "../../core/errors.js";
import { checkUserQuota } from "../billing/billing.service.js";
import type {
  CreateOccurrenceInput,
  CreateSeriesInput,
  UpdateSeriesInput,
} from "./series.schema.js";

async function invalidateSeriesMeetingsCache(seriesId: string): Promise<void> {
  const meetings = await prisma.meeting.findMany({
    where: { seriesId },
    select: { id: true },
  });
  await Promise.all(meetings.map((m) => invalidateMeetingDetailCache(m.id)));
}

export async function createSeries(userId: string, input: CreateSeriesInput) {
  let workspaceId = input.workspaceId;
  let title = input.title;
  let meetingUrl = input.meetingUrl;

  if (input.meetingId) {
    const meetingAccess = await resolveMeetingAccess(userId, input.meetingId, "member");
    if (!meetingAccess) {
      throw new AppError(404, "Meeting not found or insufficient permissions");
    }
    const sourceMeeting = await prisma.meeting.findUnique({
      where: { id: input.meetingId },
      select: { id: true, workspaceId: true, title: true, meetingUrl: true },
    });
    if (!sourceMeeting) {
      throw new AppError(404, "Meeting not found");
    }
    workspaceId = sourceMeeting.workspaceId;
    title = title ?? sourceMeeting.title;
    meetingUrl = meetingUrl ?? sourceMeeting.meetingUrl;
  }

  if (!title || !meetingUrl) {
    throw new AppError(400, "Title and meetingUrl are required");
  }

  const access = await resolveWorkspaceAccess(userId, workspaceId, "member");
  if (!access) {
    throw new AppError(403, "Workspace not found or insufficient permissions");
  }

  const uniqueDays = Array.from(new Set(input.daysOfWeek)).sort((a, b) => a - b);

  const series = await prisma.meetingSeries.create({
    data: {
      workspaceId: access.workspaceId,
      createdById: userId,
      title,
      meetingUrl,
      daysOfWeek: uniqueDays,
      timeOfDay: input.timeOfDay,
      timezone: input.timezone,
      autoJoin: input.autoJoin ?? true,
      active: true,
    },
  });

  const toLink = await prisma.meeting.findMany({
    where: {
      workspaceId: access.workspaceId,
      OR: [
        ...(input.meetingId ? [{ id: input.meetingId }] : []),
        { meetingUrl, seriesId: null },
      ],
    },
    select: { id: true, createdAt: true },
  });

  if (toLink.length > 0) {
    await prisma.$transaction(
      toLink.map((m) =>
        prisma.meeting.update({
          where: { id: m.id },
          data: {
            seriesId: series.id,
            occurrenceDate: m.createdAt,
          },
        })
      )
    );
    await Promise.all(toLink.map((m) => invalidateMeetingDetailCache(m.id)));
  }

  return {
    series,
    linkedMeetingIds: toLink.map((m) => m.id),
  };
}

export async function updateSeries(userId: string, seriesId: string, input: UpdateSeriesInput) {
  const existing = await prisma.meetingSeries.findUnique({
    where: { id: seriesId },
  });
  if (!existing) {
    throw new AppError(404, "Meeting series not found");
  }

  const access = await resolveWorkspaceAccess(userId, existing.workspaceId, "member");
  if (!access) {
    throw new AppError(403, "Insufficient permissions");
  }

  const series = await prisma.meetingSeries.update({
    where: { id: seriesId },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.meetingUrl !== undefined ? { meetingUrl: input.meetingUrl } : {}),
      ...(input.daysOfWeek !== undefined
        ? { daysOfWeek: Array.from(new Set(input.daysOfWeek)).sort((a, b) => a - b) }
        : {}),
      ...(input.timeOfDay !== undefined ? { timeOfDay: input.timeOfDay } : {}),
      ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
      ...(input.autoJoin !== undefined ? { autoJoin: input.autoJoin } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    },
  });

  await invalidateSeriesMeetingsCache(seriesId);
  return { series };
}

export async function deleteSeries(userId: string, seriesId: string) {
  const existing = await prisma.meetingSeries.findUnique({
    where: { id: seriesId },
    select: { id: true, workspaceId: true, createdById: true },
  });
  if (!existing) {
    throw new AppError(404, "Meeting series not found");
  }

  const access = await resolveWorkspaceAccess(userId, existing.workspaceId, "viewer");
  if (!access) {
    throw new AppError(404, "Meeting series not found");
  }
  const canDelete =
    access.role === "owner" ||
    access.role === "admin" ||
    existing.createdById === userId;
  if (!canDelete) {
    throw new AppError(403, "Admin, owner, or creator permission required");
  }

  await invalidateSeriesMeetingsCache(seriesId);
  await prisma.meetingSeries.delete({ where: { id: seriesId } });

  return { deleted: true, id: seriesId };
}

export async function createOccurrence(
  userId: string,
  seriesId: string,
  input: CreateOccurrenceInput
) {
  const series = await prisma.meetingSeries.findUnique({
    where: { id: seriesId },
  });
  if (!series) {
    throw new AppError(404, "Meeting series not found");
  }

  const access = await resolveWorkspaceAccess(userId, series.workspaceId, "member");
  if (!access) {
    throw new AppError(403, "Insufficient permissions");
  }

  const quota = await checkUserQuota(userId, { requireMeetingSlot: true });
  if (!quota.allowed) {
    throw new AppError(402, quota.reason ?? "Quota exceeded", "QUOTA_EXCEEDED", {
      usage: quota.usage,
    });
  }

  const meeting = await prisma.meeting.create({
    data: {
      workspaceId: series.workspaceId,
      seriesId: series.id,
      occurrenceDate: new Date(),
      title: input.title ?? series.title,
      meetingUrl: series.meetingUrl,
    },
  });

  await invalidateSeriesMeetingsCache(series.id);
  return { meeting };
}
