import { Readable } from "node:stream";
import { Router, type Router as ExpressRouter } from "express";
import { validateBody } from "../../core/middleware/validate.js";
import { UploadRecordingSchema, type UploadRecordingInput } from "./meetings.schema.js";
import * as recordingService from "./recording.service.js";

const router: ExpressRouter = Router();

router.get("/:id/recording", async (req, res) => {
  const result = await recordingService.getMeetingRecording(
    req.user!.sub,
    String(req.params.id)
  );

  if (result.kind === "redirect") {
    res.redirect(result.url);
    return;
  }

  res.setHeader("Content-Type", result.contentType ?? "audio/webm");
  if (result.body && typeof (result.body as { pipe?: unknown }).pipe === "function") {
    (result.body as NodeJS.ReadableStream).pipe(res);
    return;
  }
  if (
    result.body &&
    typeof (result.body as { transformToWebStream?: unknown }).transformToWebStream === "function"
  ) {
    const webStream = (
      result.body as { transformToWebStream: () => ReadableStream }
    ).transformToWebStream();
    Readable.fromWeb(webStream as never).pipe(res);
    return;
  }

  res.status(404).json({ error: "Recording object not found in storage" });
});

router.post("/:id/recording", validateBody(UploadRecordingSchema), async (req, res) => {
  const result = await recordingService.uploadMeetingRecording(
    req.user!.sub,
    String(req.params.id),
    req.body as UploadRecordingInput
  );
  res.status(201).json(result);
});

export default router;
