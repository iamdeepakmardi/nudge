import { Readable } from "node:stream";
import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma, resolveMeetingAccess } from "@nudge/db";
import { validateBody } from "../../middleware/validate.js";
import { storageAdapter } from "../../services/storage.service.js";

const router: ExpressRouter = Router();

const UploadRecordingSchema = z.object({
  audioBase64: z.string().min(1),
  contentType: z.string().default("audio/webm"),
  ext: z.string().default("webm"),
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
      if (
        body &&
        typeof (body as { transformToWebStream?: unknown }).transformToWebStream === "function"
      ) {
        const webStream = (
          body as { transformToWebStream: () => ReadableStream }
        ).transformToWebStream();
        Readable.fromWeb(webStream as never).pipe(res);
        return;
      }
    } catch {
      //TODO: fall through
    }
  }

  if (meeting.recordingUrl && meeting.recordingUrl.startsWith("http")) {
    res.redirect(meeting.recordingUrl);
    return;
  }

  res.status(404).json({ error: "Recording object not found in storage" });
});

// POST /api/meetings/:id/recording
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

export default router;
