import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma, resolveMeetingAccess } from "@nudge/db";
import { env } from "../../lib/env.js";
import { invalidateMeetingDetailCache } from "../../lib/cache.js";
import { validateBody } from "../../middleware/validate.js";
import { enqueueMeetingAnalysis } from "../../queues/meeting.queue.js";
import { markMeetingFailed, runAiAnalysisAndPersist } from "../../services/ai-analysis.service.js";
import { checkUserQuota } from "../../services/billing.service.js";
import { startMeetingTranscription } from "../../services/meeting-pipeline.service.js";
import { fetchTranscripts, TranscriptionServiceError } from "../../services/transcription.service.js";

const router: ExpressRouter = Router();

const UpdateSegmentSchema = z.object({
  text: z.string().min(1).optional(),
  speaker: z.string().min(1).optional(),
});

const RenameSpeakerSchema = z.object({
  oldSpeaker: z.string().min(1),
  newSpeaker: z.string().min(1),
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

    await invalidateMeetingDetailCache(access.meetingId);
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

// POST /api/meetings/:id/transcribe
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

// POST /api/meetings/:id/analyze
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

  await invalidateMeetingDetailCache(access.meetingId);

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

export default router;
