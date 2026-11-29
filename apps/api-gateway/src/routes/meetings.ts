import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma } from "@nudge/db";
import { env } from "../lib/env.js";
import { authMiddleware } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";

const router: ExpressRouter = Router();

const CreateMeetingSchema = z.object({
  title: z.string().min(1, "Title is required"),
  meetingUrl: z.url("Valid meeting URL is required"),
});

const ToggleActionItemSchema = z.object({
  done: z.boolean(),
});

// All meeting routes require a valid JWT
router.use(authMiddleware);

// GET /api/meetings?q=...&status=...
router.get("/", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status : "all";

  const meetings = await prisma.meeting.findMany({
    where: {
      workspace: { ownerId: req.user!.sub },
      ...(status !== "all" ? { status: status as "scheduled" | "recording" | "processing" | "completed" | "failed" } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { aiSummary: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
  });

  res.json({ meetings });
});

// GET /api/meetings/search?q=... (full-text search)
router.get("/search", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (!q) {
    res.json({ meetings: [] });
    return;
  }

  const meetings = await prisma.$queryRaw`
    SELECT m.id, m.title, m."meetingUrl", m.status, m."createdAt"
    FROM "Meeting" m
    JOIN "Workspace" w ON w.id = m."workspaceId"
    WHERE w."ownerId" = ${req.user!.sub}
      AND to_tsvector('english', m.title || ' ' || coalesce(m."aiSummary", ''))
          @@ plainto_tsquery('english', ${q})
    ORDER BY m."createdAt" DESC
    LIMIT 50
  `;

  res.json({ meetings });
});

// GET /api/meetings/:id
router.get("/:id", async (req, res) => {
  const meeting = await prisma.meeting.findFirst({
    where: {
      id: req.params.id,
      workspace: { ownerId: req.user!.sub },
    },
    include: {
      participants: true,
      actionItems: { orderBy: { createdAt: "asc" } },
    },
  });

  if (!meeting) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  res.json({ meeting });
});

// GET /api/meetings/:id/transcript
router.get("/:id/transcript", async (req, res) => {
  const meeting = await prisma.meeting.findFirst({
    where: {
      id: req.params.id,
      workspace: { ownerId: req.user!.sub },
    },
    select: { id: true },
  });

  if (!meeting) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  try {
    const resp = await fetch(`${env.TRANSCRIPTION_SERVICE_URL}/transcripts/${meeting.id}`);
    if (!resp.ok) {
      res.json({ meetingId: meeting.id, segments: [] });
      return;
    }
    const data = await resp.json();
    res.json(data);
  } catch {
    res.json({ meetingId: meeting.id, segments: [] });
  }
});

// POST /api/meetings/:id/transcribe (supports demo mode or base64/multipart audio upload)
router.post("/:id/transcribe", async (req, res) => {
  const meeting = await prisma.meeting.findFirst({
    where: {
      id: req.params.id,
      workspace: { ownerId: req.user!.sub },
    },
  });

  if (!meeting) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  await prisma.meeting.update({
    where: { id: meeting.id },
    data: { status: "processing", startedAt: meeting.startedAt ?? new Date() },
  });

  const contentType = req.headers["content-type"] ?? "";
  let transcribeResp: globalThis.Response;

  try {
    if (contentType.includes("multipart/form-data")) {
      transcribeResp = await fetch(
        `${env.TRANSCRIPTION_SERVICE_URL}/transcribe/file?meeting_id=${encodeURIComponent(meeting.id)}`,
        {
          method: "POST",
          headers: { "content-type": contentType },
          body: req as unknown as BodyInit,
          duplex: "half",
        } as RequestInit
      );
    } else {
      const body = (req.body ?? {}) as { mode?: string; audioBase64?: string; filename?: string; mimeType?: string };
      if (body.mode === "upload" && body.audioBase64) {
        const buffer = Buffer.from(body.audioBase64, "base64");
        const form = new FormData();
        form.append("file", new Blob([buffer], { type: body.mimeType ?? "audio/webm" }), body.filename ?? "recording.webm");
        transcribeResp = await fetch(
          `${env.TRANSCRIPTION_SERVICE_URL}/transcribe/file?meeting_id=${encodeURIComponent(meeting.id)}`,
          { method: "POST", body: form }
        );
      } else {
        transcribeResp = await fetch(
          `${env.TRANSCRIPTION_SERVICE_URL}/transcribe/demo?meeting_id=${encodeURIComponent(meeting.id)}`,
          { method: "POST" }
        );
      }
    }
  } catch {
    await prisma.meeting.update({ where: { id: meeting.id }, data: { status: "failed" } });
    res.status(502).json({ error: "Transcription service unavailable" });
    return;
  }

  if (!transcribeResp.ok) {
    await prisma.meeting.update({ where: { id: meeting.id }, data: { status: "failed" } });
    res.status(502).json({ error: "Transcription failed" });
    return;
  }

  const transcribed = (await transcribeResp.json()) as {
    segments?: Array<{
      id: string;
      meetingId: string;
      speaker: string;
      text: string;
      startTimeMs: number;
      endTimeMs: number;
      confidence: number;
      isFinal: boolean;
    }>;
  };
  const segments = transcribed.segments ?? [];
  const transcriptText = segments.map((s) => `${s.speaker}: ${s.text}`).join("\n");

  // Trigger AI analysis directly as well so pipeline works even without NATS running
  try {
    const aiResp = await fetch(`${env.AI_SERVICE_URL}/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        meeting_id: meeting.id,
        transcript: transcriptText,
        segments,
      }),
    });
    if (aiResp.ok) {
      const analysis = (await aiResp.json()) as {
        summary?: string[];
        decisions?: string[];
        action_items?: Array<{ owner: string; task: string; deadline: string }>;
      };
      const summaryLines = [
        ...(analysis.summary ?? []).map((s) => `• ${s}`),
        ...(analysis.decisions?.length ? ["", "Decisions:", ...analysis.decisions.map((d) => `• ${d}`)] : []),
      ].join("\n");

      // Compute participant talk percentages
      const totals = new Map<string, number>();
      for (const seg of segments) {
        const dur = Math.max(1, seg.endTimeMs - seg.startTimeMs);
        totals.set(seg.speaker, (totals.get(seg.speaker) ?? 0) + dur);
      }
      const grandTotal = Array.from(totals.values()).reduce((a, b) => a + b, 0) || 1;

      await prisma.$transaction([
        prisma.participant.deleteMany({ where: { meetingId: meeting.id } }),
        prisma.actionItem.deleteMany({ where: { meetingId: meeting.id } }),
        prisma.meeting.update({
          where: { id: meeting.id },
          data: {
            status: "completed",
            aiSummary: summaryLines || "Meeting processed.",
            endedAt: new Date(),
            participants: {
              create: Array.from(totals.entries()).map(([name, dur]) => ({
                name,
                talkPct: Math.round((dur / grandTotal) * 100),
              })),
            },
            actionItems: {
              create: (analysis.action_items ?? []).map((item) => ({
                ownerName: item.owner,
                task: item.task,
                deadline: item.deadline,
              })),
            },
          },
        }),
      ]);
    }
  } catch {
    // If AI service is unavailable, NATS subscriber may still complete it asynchronously
  }

  const updated = await prisma.meeting.findUnique({
    where: { id: meeting.id },
    include: { participants: true, actionItems: { orderBy: { createdAt: "asc" } } },
  });

  res.json({ meeting: updated, segments });
});

// PATCH /api/meetings/:id/action-items/:itemId
router.patch("/:id/action-items/:itemId", validateBody(ToggleActionItemSchema), async (req, res) => {
  const meeting = await prisma.meeting.findFirst({
    where: {
      id: String(req.params.id),
      workspace: { ownerId: req.user!.sub },
    },
    select: { id: true },
  });

  if (!meeting) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  const existing = await prisma.actionItem.findFirst({
    where: { id: String(req.params.itemId), meetingId: meeting.id },
  });

  if (!existing) {
    res.status(404).json({ error: "Action item not found" });
    return;
  }

  const { done } = req.body as z.infer<typeof ToggleActionItemSchema>;
  const actionItem = await prisma.actionItem.update({
    where: { id: existing.id },
    data: { done },
  });

  res.json({ actionItem });
});

// POST /api/meetings
router.post("/", validateBody(CreateMeetingSchema), async (req, res) => {
  const { title, meetingUrl } = req.body as z.infer<typeof CreateMeetingSchema>;

  const workspace = await prisma.workspace.findFirst({
    where: { ownerId: req.user!.sub },
  });

  if (!workspace) {
    res.status(404).json({ error: "Workspace not found" });
    return;
  }

  const meeting = await prisma.meeting.create({
    data: {
      workspaceId: workspace.id,
      title,
      meetingUrl,
    },
  });

  res.status(201).json({ meeting });
});

export default router;
