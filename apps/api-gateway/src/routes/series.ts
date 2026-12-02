import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma, resolveMeetingAccess, resolveWorkspaceAccess } from "@nudge/db";
import { invalidateMeetingDetailCache } from "../lib/cache.js";
import { authMiddleware } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { checkUserQuota } from "../services/billing.service.js";

const router: ExpressRouter = Router();

router.use(authMiddleware);

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const TimeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "timeOfDay must be in HH:MM 24-hour format");

const TimezoneSchema = z
  .string()
  .min(1, "Timezone is required")
  .refine(isValidTimeZone, "Invalid IANA timezone");

const DaysOfWeekSchema = z
  .array(z.number().int().min(0).max(6))
  .min(1, "Select at least one day of the week")
  .max(7);

const CreateSeriesSchema = z.object({
  meetingId: z.uuid().optional(),
  workspaceId: z.uuid().optional(),
  title: z.string().trim().min(1, "Title is required").optional(),
  meetingUrl: z.url("Valid meeting URL is required").optional(),
  daysOfWeek: DaysOfWeekSchema,
  timeOfDay: TimeOfDaySchema,
  timezone: TimezoneSchema,
  autoJoin: z.boolean().optional().default(true),
});

const UpdateSeriesSchema = z.object({
  title: z.string().trim().min(1).optional(),
  meetingUrl: z.url().optional(),
  daysOfWeek: DaysOfWeekSchema.optional(),
  timeOfDay: TimeOfDaySchema.optional(),
  timezone: TimezoneSchema.optional(),
  autoJoin: z.boolean().optional(),
  active: z.boolean().optional(),
});

const CreateOccurrenceSchema = z.object({
  title: z.string().trim().min(1).optional(),
});

async function invalidateSeriesMeetingsCache(seriesId: string): Promise<void> {
  const meetings = await prisma.meeting.findMany({
    where: { seriesId },
    select: { id: true },
  });
  await Promise.all(meetings.map((m) => invalidateMeetingDetailCache(m.id)));
}

// POST /api/series
router.post("/", validateBody(CreateSeriesSchema), async (req, res) => {
  const body = req.body as z.infer<typeof CreateSeriesSchema>;
  const userId = req.user!.sub;

  let workspaceId = body.workspaceId;
  let title = body.title;
  let meetingUrl = body.meetingUrl;

  if (body.meetingId) {
    const meetingAccess = await resolveMeetingAccess(userId, body.meetingId, "member");
    if (!meetingAccess) {
      res.status(404).json({ error: "Meeting not found or insufficient permissions" });
      return;
    }
    const sourceMeeting = await prisma.meeting.findUnique({
      where: { id: body.meetingId },
      select: { id: true, workspaceId: true, title: true, meetingUrl: true },
    });
    if (!sourceMeeting) {
      res.status(404).json({ error: "Meeting not found" });
      return;
    }
    workspaceId = sourceMeeting.workspaceId;
    title = title ?? sourceMeeting.title;
    meetingUrl = meetingUrl ?? sourceMeeting.meetingUrl;
  }

  if (!title || !meetingUrl) {
    res.status(400).json({ error: "Title and meetingUrl are required" });
    return;
  }

  const access = await resolveWorkspaceAccess(userId, workspaceId, "member");
  if (!access) {
    res.status(403).json({ error: "Workspace not found or insufficient permissions" });
    return;
  }

  const uniqueDays = Array.from(new Set(body.daysOfWeek)).sort((a, b) => a - b);

  const series = await prisma.meetingSeries.create({
    data: {
      workspaceId: access.workspaceId,
      createdById: userId,
      title,
      meetingUrl,
      daysOfWeek: uniqueDays,
      timeOfDay: body.timeOfDay,
      timezone: body.timezone,
      autoJoin: body.autoJoin ?? true,
      active: true,
    },
  });

  // Link the source meeting (if provided) and any unlinked workspace meetings with the same URL
  const toLink = await prisma.meeting.findMany({
    where: {
      workspaceId: access.workspaceId,
      OR: [
        ...(body.meetingId ? [{ id: body.meetingId }] : []),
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

  res.status(201).json({
    series,
    linkedMeetingIds: toLink.map((m) => m.id),
  });
});

// PATCH /api/series/:seriesId
router.patch("/:seriesId", validateBody(UpdateSeriesSchema), async (req, res) => {
  const seriesId = String(req.params.seriesId);
  const existing = await prisma.meetingSeries.findUnique({
    where: { id: seriesId },
  });
  if (!existing) {
    res.status(404).json({ error: "Meeting series not found" });
    return;
  }

  const access = await resolveWorkspaceAccess(req.user!.sub, existing.workspaceId, "member");
  if (!access) {
    res.status(403).json({ error: "Insufficient permissions" });
    return;
  }

  const body = req.body as z.infer<typeof UpdateSeriesSchema>;
  const series = await prisma.meetingSeries.update({
    where: { id: seriesId },
    data: {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.meetingUrl !== undefined ? { meetingUrl: body.meetingUrl } : {}),
      ...(body.daysOfWeek !== undefined
        ? { daysOfWeek: Array.from(new Set(body.daysOfWeek)).sort((a, b) => a - b) }
        : {}),
      ...(body.timeOfDay !== undefined ? { timeOfDay: body.timeOfDay } : {}),
      ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
      ...(body.autoJoin !== undefined ? { autoJoin: body.autoJoin } : {}),
      ...(body.active !== undefined ? { active: body.active } : {}),
    },
  });

  await invalidateSeriesMeetingsCache(seriesId);
  res.json({ series });
});

// DELETE /api/series/:seriesId
router.delete("/:seriesId", async (req, res) => {
  const seriesId = String(req.params.seriesId);
  const existing = await prisma.meetingSeries.findUnique({
    where: { id: seriesId },
    select: { id: true, workspaceId: true, createdById: true },
  });
  if (!existing) {
    res.status(404).json({ error: "Meeting series not found" });
    return;
  }

  const access = await resolveWorkspaceAccess(req.user!.sub, existing.workspaceId, "viewer");
  if (!access) {
    res.status(404).json({ error: "Meeting series not found" });
    return;
  }
  const canDelete =
    access.role === "owner" ||
    access.role === "admin" ||
    existing.createdById === req.user!.sub;
  if (!canDelete) {
    res.status(403).json({ error: "Admin, owner, or creator permission required" });
    return;
  }

  await invalidateSeriesMeetingsCache(seriesId);
  await prisma.meetingSeries.delete({ where: { id: seriesId } });

  res.json({ deleted: true, id: seriesId });
});

// POST /api/series/:seriesId/occurrences
router.post("/:seriesId/occurrences", validateBody(CreateOccurrenceSchema), async (req, res) => {
  const seriesId = String(req.params.seriesId);
  const series = await prisma.meetingSeries.findUnique({
    where: { id: seriesId },
  });
  if (!series) {
    res.status(404).json({ error: "Meeting series not found" });
    return;
  }

  const access = await resolveWorkspaceAccess(req.user!.sub, series.workspaceId, "member");
  if (!access) {
    res.status(403).json({ error: "Insufficient permissions" });
    return;
  }

  const quota = await checkUserQuota(req.user!.sub, { requireMeetingSlot: true });
  if (!quota.allowed) {
    res.status(402).json({ error: quota.reason, code: "QUOTA_EXCEEDED", usage: quota.usage });
    return;
  }

  const body = req.body as z.infer<typeof CreateOccurrenceSchema>;
  const now = new Date();
  const meeting = await prisma.meeting.create({
    data: {
      workspaceId: series.workspaceId,
      seriesId: series.id,
      occurrenceDate: now,
      title: body.title ?? series.title,
      meetingUrl: series.meetingUrl,
    },
  });

  await invalidateSeriesMeetingsCache(series.id);
  res.status(201).json({ meeting });
});

export default router;
