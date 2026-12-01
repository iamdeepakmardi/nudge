import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma, resolveMeetingAccess, resolveWorkspaceAccess } from "@nudge/db";
import { validateBody } from "../../middleware/validate.js";
import { checkUserQuota } from "../../services/billing.service.js";
import { storageAdapter } from "../../services/storage.service.js";

const router: ExpressRouter = Router();

const CreateMeetingSchema = z.object({
  title: z.string().min(1, "Title is required"),
  meetingUrl: z.url("Valid meeting URL is required"),
  workspaceId: z.uuid().optional(),
});

const UpdateMeetingSchema = z.object({
  title: z.string().min(1).optional(),
  meetingUrl: z.url().optional(),
  status: z.enum(["scheduled", "recording", "processing", "completed", "failed"]).optional(),
});

// GET /api/meetings?q=...&status=...&workspaceId=...&page=1&limit=12
router.get("/", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status : "all";
  const workspaceId =
    typeof req.query.workspaceId === "string" && req.query.workspaceId.trim()
      ? req.query.workspaceId.trim()
      : undefined;
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
  const limit = Math.min(
    50,
    Math.max(1, Number.parseInt(String(req.query.limit ?? "12"), 10) || 12)
  );
  const skip = (page - 1) * limit;

  const where = {
    workspace: {
      OR: [
        { ownerId: req.user!.sub },
        { members: { some: { userId: req.user!.sub } } },
      ],
    },
    ...(workspaceId ? { workspaceId } : {}),
    ...(status !== "all"
      ? { status: status as "scheduled" | "recording" | "processing" | "completed" | "failed" }
      : {}),
    ...(q
      ? {
          OR: [
            { title: { contains: q, mode: "insensitive" as const } },
            { aiSummary: { contains: q, mode: "insensitive" as const } },
            {
              transcriptSegments: {
                some: { text: { contains: q, mode: "insensitive" as const } },
              },
            },
          ],
        }
      : {}),
  };

  const [rawMeetings, total] = await Promise.all([
    prisma.meeting.findMany({
      where,
      include: {
        workspace: {
          select: {
            ownerId: true,
            members: {
              where: { userId: req.user!.sub },
              select: { role: true },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.meeting.count({ where }),
  ]);

  const meetings = rawMeetings.map(({ workspace, ...m }) => ({
    ...m,
    userRole:
      workspace.ownerId === req.user!.sub
        ? "owner"
        : (workspace.members[0]?.role ?? "viewer"),
  }));

  res.json({
    meetings,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

// GET /api/meetings/search?q=...&status=...&workspaceId=...
router.get("/search", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (!q) {
    res.json({ meetings: [] });
    return;
  }

  const rawStatus = typeof req.query.status === "string" ? req.query.status.trim() : "all";
  const allowedStatuses = ["scheduled", "recording", "processing", "completed", "failed"];
  const statusFilter = allowedStatuses.includes(rawStatus) ? rawStatus : null;
  const workspaceId =
    typeof req.query.workspaceId === "string" && req.query.workspaceId.trim()
      ? req.query.workspaceId.trim()
      : null;

  const meetings = await prisma.$queryRaw`
    SELECT DISTINCT ON (m.id)
      m.id,
      m.title,
      m."meetingUrl",
      m.status,
      m."createdAt",
      m."sentimentLabel",
      ts.text AS "matchedSnippet"
    FROM "Meeting" m
    JOIN "Workspace" w ON w.id = m."workspaceId"
    LEFT JOIN "WorkspaceMember" wm ON wm."workspaceId" = w.id AND wm."userId" = ${req.user!.sub}
    LEFT JOIN "TranscriptSegment" ts ON ts."meetingId" = m.id
    WHERE (w."ownerId" = ${req.user!.sub} OR wm."userId" IS NOT NULL)
      AND (${statusFilter === null} OR m.status::text = ${statusFilter ?? ""})
      AND (${workspaceId === null} OR m."workspaceId" = ${workspaceId ?? ""})
      AND (
        to_tsvector('english', coalesce(m.title, '') || ' ' || coalesce(m."aiSummary", ''))
          @@ plainto_tsquery('english', ${q})
        OR to_tsvector('english', coalesce(ts.text, ''))
          @@ plainto_tsquery('english', ${q})
      )
    ORDER BY m.id, m."createdAt" DESC
    LIMIT 50
  `;

  res.json({ meetings });
});

// GET /api/meetings/:id
router.get("/:id", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "viewer");
  if (!access) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  const meeting = await prisma.meeting.findUnique({
    where: { id: access.meetingId },
    include: {
      participants: true,
      actionItems: {
        include: { assignee: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  res.json({ meeting, role: access.role });
});

// PATCH /api/meetings/:id (admin or owner only)
router.patch("/:id", validateBody(UpdateMeetingSchema), async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "admin");
  if (!access) {
    const canView = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "viewer");
    res.status(canView ? 403 : 404).json({
      error: canView ? "Admin or owner permission required" : "Meeting not found",
    });
    return;
  }

  const body = req.body as z.infer<typeof UpdateMeetingSchema>;
  const meeting = await prisma.meeting.update({
    where: { id: access.meetingId },
    data: {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.meetingUrl !== undefined ? { meetingUrl: body.meetingUrl } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
    },
    include: {
      participants: true,
      actionItems: {
        include: { assignee: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  res.json({ meeting });
});

// DELETE /api/meetings/:id (admin or owner only)
router.delete("/:id", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "admin");
  if (!access) {
    const canView = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "viewer");
    res.status(canView ? 403 : 404).json({
      error: canView ? "Admin or owner permission required" : "Meeting not found",
    });
    return;
  }

  const existing = await prisma.meeting.findUnique({
    where: { id: access.meetingId },
    select: { recordingKey: true },
  });

  await prisma.meeting.delete({ where: { id: access.meetingId } });

  if (existing?.recordingKey) {
    await storageAdapter.deleteObject(existing.recordingKey).catch(() => {});
  }

  res.json({ deleted: true, id: access.meetingId });
});

// POST /api/meetings
router.post("/", validateBody(CreateMeetingSchema), async (req, res) => {
  const { title, meetingUrl, workspaceId } = req.body as z.infer<typeof CreateMeetingSchema>;

  const access = await resolveWorkspaceAccess(req.user!.sub, workspaceId, "member");
  if (!access) {
    res.status(403).json({ error: "Workspace not found or insufficient permissions" });
    return;
  }

  const quota = await checkUserQuota(req.user!.sub, { requireMeetingSlot: true });
  if (!quota.allowed) {
    res.status(402).json({ error: quota.reason, code: "QUOTA_EXCEEDED", usage: quota.usage });
    return;
  }

  const meeting = await prisma.meeting.create({
    data: {
      workspaceId: access.workspaceId,
      title,
      meetingUrl,
    },
  });

  res.status(201).json({ meeting });
});

export default router;
