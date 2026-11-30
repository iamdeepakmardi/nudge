import { Readable } from "node:stream";
import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma, resolveMeetingAccess, resolveWorkspaceAccess } from "@nudge/db";
import { publishNatsEvent } from "../events/nats.js";
import { env } from "../lib/env.js";
import { authMiddleware } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { enqueueMeetingAnalysis } from "../queues/meeting.queue.js";
import { markMeetingFailed, runAiAnalysisAndPersist } from "../services/ai-analysis.service.js";
import { BotServiceError, botServiceClient } from "../services/bot.service.js";
import { checkUserQuota } from "../services/billing.service.js";
import { startMeetingTranscription } from "../services/meeting-pipeline.service.js";
import { storageAdapter } from "../services/storage.service.js";
import { fetchTranscripts, TranscriptionServiceError } from "../services/transcription.service.js";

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

const CreateActionItemSchema = z.object({
  task: z.string().min(1, "Task is required"),
  ownerName: z.string().min(1).default("Unassigned"),
  deadline: z.string().optional(),
  assigneeId: z.uuid().nullable().optional(),
});

const UpdateActionItemSchema = z.object({
  done: z.boolean().optional(),
  task: z.string().min(1).optional(),
  ownerName: z.string().min(1).optional(),
  deadline: z.string().nullable().optional(),
  assigneeId: z.uuid().nullable().optional(),
});

const UpdateSegmentSchema = z.object({
  text: z.string().min(1).optional(),
  speaker: z.string().min(1).optional(),
});

const RenameSpeakerSchema = z.object({
  oldSpeaker: z.string().min(1),
  newSpeaker: z.string().min(1),
});

const UploadRecordingSchema = z.object({
  audioBase64: z.string().min(1),
  contentType: z.string().default("audio/webm"),
  ext: z.string().default("webm"),
});

const BotJoinBodySchema = z.object({
  botName: z.string().min(1).optional(),
});

function formatMs(ms: number, vtt = false): string {
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const millis = ms % 1000;
  const sep = vtt ? "." : ",";
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}${sep}${String(millis).padStart(3, "0")}`;
}

// All meeting routes require a valid JWT
router.use(authMiddleware);

// GET /api/meetings?q=...&status=...&workspaceId=...&page=1&limit=12
router.get("/", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status : "all";
  const workspaceId =
    typeof req.query.workspaceId === "string" && req.query.workspaceId.trim()
      ? req.query.workspaceId.trim()
      : undefined;
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit ?? "12"), 10) || 12));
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

// GET /api/meetings/search?q=...&status=...&workspaceId=... (PostgreSQL GIN full-text search across Meeting + TranscriptSegment)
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

// POST /api/meetings/:id/bot/join
router.post("/:id/bot/join", validateBody(BotJoinBodySchema), async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
  }

  const meeting = await prisma.meeting.findUnique({
    where: { id: access.meetingId },
    select: { id: true, meetingUrl: true, workspaceId: true },
  });
  if (!meeting) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  const quota = await checkUserQuota(req.user!.sub);
  if (!quota.allowed) {
    res.status(402).json({ error: quota.reason, code: "QUOTA_EXCEEDED", usage: quota.usage });
    return;
  }

  const { botName } = req.body as z.infer<typeof BotJoinBodySchema>;

  try {
    const result = await botServiceClient.joinMeeting({
      meetingId: meeting.id,
      meetingUrl: meeting.meetingUrl,
      workspaceId: meeting.workspaceId,
      botName,
      autoRecord: true,
    });
    res.status(202).json(result);
  } catch (err) {
    if (err instanceof BotServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(502).json({ error: "Bot service unavailable" });
  }
});

// POST /api/meetings/:id/bot/leave
router.post("/:id/bot/leave", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
  }

  try {
    const result = await botServiceClient.leaveMeeting(access.meetingId);
    res.json(result);
  } catch (err) {
    if (err instanceof BotServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(502).json({ error: "Bot service unavailable" });
  }
});

// GET /api/meetings/:id/bot/status
router.get("/:id/bot/status", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "viewer");
  if (!access) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  try {
    const result = await botServiceClient.getStatus(access.meetingId);
    res.json(result);
  } catch {
    const meeting = await prisma.meeting.findUnique({
      where: { id: access.meetingId },
      select: { id: true, botId: true, botStatus: true, recordingUrl: true },
    });
    res.json({ session: meeting });
  }
});

// GET /api/meetings/:id/recording
router.get("/:id/recording", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "viewer");
  if (!access) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  const meeting = await prisma.meeting.findUnique({
    where: { id: access.meetingId },
    select: { recordingKey: true, recordingUrl: true },
  });

  if (!meeting?.recordingKey && !meeting?.recordingUrl) {
    res.status(404).json({ error: "No recording available for this meeting" });
    return;
  }

  if (meeting.recordingKey) {
    try {
      const { body, contentType } = await storageAdapter.getObjectStream(meeting.recordingKey);
      res.setHeader("Content-Type", contentType ?? "audio/webm");
      if (body && typeof (body as { pipe?: unknown }).pipe === "function") {
        (body as NodeJS.ReadableStream).pipe(res);
        return;
      }
      if (body && typeof (body as { transformToWebStream?: unknown }).transformToWebStream === "function") {
        const webStream = (body as { transformToWebStream: () => ReadableStream }).transformToWebStream();
        Readable.fromWeb(webStream as never).pipe(res);
        return;
      }
    } catch {
      // fall through
    }
  }

  if (meeting.recordingUrl && meeting.recordingUrl.startsWith("http")) {
    res.redirect(meeting.recordingUrl);
    return;
  }

  res.status(404).json({ error: "Recording object not found in storage" });
});

// POST /api/meetings/:id/recording (upload browser recording to S3)
router.post("/:id/recording", validateBody(UploadRecordingSchema), async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
  }

  const { audioBase64, contentType, ext } = req.body as z.infer<typeof UploadRecordingSchema>;
  const buffer = Buffer.from(audioBase64, "base64");
  const { key, url } = await storageAdapter.uploadAudio(access.meetingId, buffer, contentType, ext);

  const meeting = await prisma.meeting.update({
    where: { id: access.meetingId },
    data: { recordingKey: key, recordingUrl: url },
    select: { id: true, recordingKey: true, recordingUrl: true },
  });

  res.status(201).json({ meeting });
});

// GET /api/meetings/:id/transcript
router.get("/:id/transcript", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "viewer");
  if (!access) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  const pgSegments = await prisma.transcriptSegment.findMany({
    where: { meetingId: access.meetingId },
    orderBy: { startTimeMs: "asc" },
  });

  if (pgSegments.length > 0) {
    res.json({ meetingId: access.meetingId, segments: pgSegments });
    return;
  }

  const data = await fetchTranscripts(access.meetingId);
  res.json(data);
});

// PATCH /api/meetings/:id/transcript/segments/:segmentId
router.patch(
  "/:id/transcript/segments/:segmentId",
  validateBody(UpdateSegmentSchema),
  async (req, res) => {
    const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
    if (!access) {
      res.status(404).json({ error: "Meeting not found or insufficient permissions" });
      return;
    }

    const segmentId = String(req.params.segmentId);
    const { text, speaker } = req.body as z.infer<typeof UpdateSegmentSchema>;

    const existing = await prisma.transcriptSegment.findFirst({
      where: { id: segmentId, meetingId: access.meetingId },
    });

    let updated = existing;
    if (existing) {
      updated = await prisma.transcriptSegment.update({
        where: { id: existing.id },
        data: {
          ...(text !== undefined ? { text } : {}),
          ...(speaker !== undefined ? { speaker } : {}),
        },
      });
    }

    await fetch(
      `${env.TRANSCRIPTION_SERVICE_URL}/transcripts/${encodeURIComponent(access.meetingId)}/segments/${encodeURIComponent(segmentId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, speaker }),
      }
    ).catch(() => {});

    res.json({ segment: updated ?? { id: segmentId, meetingId: access.meetingId, text, speaker } });
  }
);

// POST /api/meetings/:id/transcript/speakers/rename
router.post(
  "/:id/transcript/speakers/rename",
  validateBody(RenameSpeakerSchema),
  async (req, res) => {
    const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
    if (!access) {
      res.status(404).json({ error: "Meeting not found or insufficient permissions" });
      return;
    }

    const { oldSpeaker, newSpeaker } = req.body as z.infer<typeof RenameSpeakerSchema>;

    await prisma.$transaction([
      prisma.transcriptSegment.updateMany({
        where: { meetingId: access.meetingId, speaker: oldSpeaker },
        data: { speaker: newSpeaker },
      }),
      prisma.participant.updateMany({
        where: { meetingId: access.meetingId, name: oldSpeaker },
        data: { name: newSpeaker },
      }),
    ]);

    await fetch(
      `${env.TRANSCRIPTION_SERVICE_URL}/transcripts/${encodeURIComponent(access.meetingId)}/speakers/rename`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldSpeaker, newSpeaker }),
      }
    ).catch(() => {});

    res.json({ updated: true, oldSpeaker, newSpeaker });
  }
);

// GET /api/meetings/:id/transcript/export?format=txt|json|srt|vtt
router.get("/:id/transcript/export", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "viewer");
  if (!access) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  const format = String(req.query.format ?? "txt").toLowerCase();
  const meeting = await prisma.meeting.findUnique({
    where: { id: access.meetingId },
    select: { title: true },
  });

  const pgSegments = await prisma.transcriptSegment.findMany({
    where: { meetingId: access.meetingId },
    orderBy: { startTimeMs: "asc" },
  });
  const segments =
    pgSegments.length > 0 ? pgSegments : (await fetchTranscripts(access.meetingId)).segments;

  const safeTitle = (meeting?.title ?? "transcript").replace(/[^a-z0-9-_]+/gi, "_");

  if (format === "json") {
    res.setHeader("Content-Disposition", `attachment; filename="${safeTitle}.json"`);
    res.json({ meetingId: access.meetingId, title: meeting?.title, segments });
    return;
  }

  if (format === "srt") {
    const srt = segments
      .map(
        (s, idx) =>
          `${idx + 1}\n${formatMs(s.startTimeMs)} --> ${formatMs(s.endTimeMs)}\n${s.speaker}: ${s.text}\n`
      )
      .join("\n");
    res.setHeader("Content-Type", "application/x-subrip");
    res.setHeader("Content-Disposition", `attachment; filename="${safeTitle}.srt"`);
    res.send(srt);
    return;
  }

  if (format === "vtt") {
    const vtt =
      "WEBVTT\n\n" +
      segments
        .map(
          (s) =>
            `${formatMs(s.startTimeMs, true)} --> ${formatMs(s.endTimeMs, true)}\n<v ${s.speaker}>${s.text}\n`
        )
        .join("\n");
    res.setHeader("Content-Type", "text/vtt");
    res.setHeader("Content-Disposition", `attachment; filename="${safeTitle}.vtt"`);
    res.send(vtt);
    return;
  }

  const txt = segments
    .map((s) => `[${formatMs(s.startTimeMs, true)}] ${s.speaker}: ${s.text}`)
    .join("\n");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${safeTitle}.txt"`);
  res.send(txt);
});

// POST /api/meetings/:id/transcribe (supports demo mode or base64/multipart audio upload)
router.post("/:id/transcribe", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
  }

  const meeting = await prisma.meeting.findUnique({
    where: { id: access.meetingId },
    select: { id: true, meetingUrl: true, startedAt: true },
  });

  if (!meeting) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  const quota = await checkUserQuota(req.user!.sub);
  if (!quota.allowed) {
    res.status(402).json({ error: quota.reason, code: "QUOTA_EXCEEDED", usage: quota.usage });
    return;
  }

  try {
    const result = await startMeetingTranscription(meeting, req);
    res.status(202).json(result);
  } catch (err) {
    if (err instanceof TranscriptionServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// POST /api/meetings/:id/analyze (re-run AI analysis on existing transcript)
router.post("/:id/analyze", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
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
    res.status(400).json({ error: "No transcript segments available to analyze" });
    return;
  }

  const meeting = await prisma.meeting.update({
    where: { id: access.meetingId },
    data: { status: "processing" },
    include: {
      participants: true,
      actionItems: {
        include: { assignee: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  let mode: "bullmq" | "async-fallback" = "bullmq";
  const enqueued = await enqueueMeetingAnalysis({ meetingId: access.meetingId, segments });
  if (!enqueued) {
    mode = "async-fallback";
    void runAiAnalysisAndPersist({ meetingId: access.meetingId, segments }).catch(async () => {
      await markMeetingFailed(access.meetingId).catch(() => {});
    });
  }

  res.status(202).json({ meeting, mode });
});

async function resolveWorkspaceAssignee(workspaceId: string, assigneeId: string) {
  const workspace = await prisma.workspace.findFirst({
    where: {
      id: workspaceId,
      OR: [{ ownerId: assigneeId }, { members: { some: { userId: assigneeId } } }],
    },
    select: { id: true },
  });
  if (!workspace) return null;

  return prisma.user.findUnique({
    where: { id: assigneeId },
    select: { id: true, name: true, email: true },
  });
}

// POST /api/meetings/:id/action-items
router.post("/:id/action-items", validateBody(CreateActionItemSchema), async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
  }

  const { task, ownerName, deadline, assigneeId } = req.body as z.infer<typeof CreateActionItemSchema>;
  let assignee: { id: string; name: string; email: string } | null = null;
  if (assigneeId) {
    assignee = await resolveWorkspaceAssignee(access.workspaceId, assigneeId);
    if (!assignee) {
      res.status(400).json({ error: "Assignee must be a member of this workspace" });
      return;
    }
  }

  const resolvedOwnerName =
    assignee && (!ownerName || ownerName === "Unassigned") ? assignee.name : ownerName;

  const actionItem = await prisma.actionItem.create({
    data: {
      meetingId: access.meetingId,
      task,
      ownerName: resolvedOwnerName,
      deadline: deadline ?? null,
      assigneeId: assignee?.id ?? null,
    },
    include: { assignee: { select: { id: true, name: true, email: true } } },
  });

  if (assignee) {
    const meeting = await prisma.meeting.findUnique({
      where: { id: access.meetingId },
      select: { title: true },
    });
    const assigner = await prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { name: true },
    });
    await publishNatsEvent("action_item.assigned", {
      actionItemId: actionItem.id,
      meetingId: access.meetingId,
      meetingTitle: meeting?.title ?? "Meeting",
      task: actionItem.task,
      deadline: actionItem.deadline,
      assigneeEmail: assignee.email,
      assigneeName: assignee.name,
      assignedBy: assigner?.name ?? "A teammate",
    });
  }

  res.status(201).json({ actionItem });
});

// PATCH /api/meetings/:id/action-items/:itemId
router.patch("/:id/action-items/:itemId", validateBody(UpdateActionItemSchema), async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
  }

  const existing = await prisma.actionItem.findFirst({
    where: { id: String(req.params.itemId), meetingId: access.meetingId },
  });

  if (!existing) {
    res.status(404).json({ error: "Action item not found" });
    return;
  }

  const body = req.body as z.infer<typeof UpdateActionItemSchema>;
  let assignee: { id: string; name: string; email: string } | null = null;
  if (body.assigneeId) {
    assignee = await resolveWorkspaceAssignee(access.workspaceId, body.assigneeId);
    if (!assignee) {
      res.status(400).json({ error: "Assignee must be a member of this workspace" });
      return;
    }
  }

  const resolvedOwnerName =
    body.ownerName !== undefined
      ? body.ownerName
      : assignee
        ? assignee.name
        : undefined;

  const actionItem = await prisma.actionItem.update({
    where: { id: existing.id },
    data: {
      ...(body.done !== undefined ? { done: body.done } : {}),
      ...(body.task !== undefined ? { task: body.task } : {}),
      ...(resolvedOwnerName !== undefined ? { ownerName: resolvedOwnerName } : {}),
      ...(body.deadline !== undefined ? { deadline: body.deadline } : {}),
      ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
    },
    include: { assignee: { select: { id: true, name: true, email: true } } },
  });

  if (assignee && assignee.id !== existing.assigneeId) {
    const meeting = await prisma.meeting.findUnique({
      where: { id: access.meetingId },
      select: { title: true },
    });
    const assigner = await prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { name: true },
    });
    await publishNatsEvent("action_item.assigned", {
      actionItemId: actionItem.id,
      meetingId: access.meetingId,
      meetingTitle: meeting?.title ?? "Meeting",
      task: actionItem.task,
      deadline: actionItem.deadline,
      assigneeEmail: assignee.email,
      assigneeName: assignee.name,
      assignedBy: assigner?.name ?? "A teammate",
    });
  }

  res.json({ actionItem });
});

// DELETE /api/meetings/:id/action-items/:itemId
router.delete("/:id/action-items/:itemId", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
  }

  const existing = await prisma.actionItem.findFirst({
    where: { id: String(req.params.itemId), meetingId: access.meetingId },
  });

  if (!existing) {
    res.status(404).json({ error: "Action item not found" });
    return;
  }

  await prisma.actionItem.delete({ where: { id: existing.id } });
  res.json({ deleted: true, id: existing.id });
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
