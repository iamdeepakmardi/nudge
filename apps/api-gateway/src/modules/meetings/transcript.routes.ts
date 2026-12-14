import { Router, type Router as ExpressRouter } from "express";
import { validateBody } from "../../core/middleware/validate.js";
import {
  RenameSpeakerSchema,
  UpdateSegmentSchema,
  type RenameSpeakerInput,
  type UpdateSegmentInput,
} from "./meetings.schema.js";
import * as transcriptService from "./transcript.service.js";

const router: ExpressRouter = Router();

router.get("/:id/transcript", async (req, res) => {
  const result = await transcriptService.getTranscript(req.user!.sub, String(req.params.id));
  res.json(result);
});

router.patch(
  "/:id/transcript/segments/:segmentId",
  validateBody(UpdateSegmentSchema),
  async (req, res) => {
    const result = await transcriptService.updateTranscriptSegment(
      req.user!.sub,
      String(req.params.id),
      String(req.params.segmentId),
      req.body as UpdateSegmentInput
    );
    res.json(result);
  }
);

router.post(
  "/:id/transcript/speakers/rename",
  validateBody(RenameSpeakerSchema),
  async (req, res) => {
    const result = await transcriptService.renameSpeaker(
      req.user!.sub,
      String(req.params.id),
      req.body as RenameSpeakerInput
    );
    res.json(result);
  }
);

router.get("/:id/transcript/export", async (req, res) => {
  const result = await transcriptService.exportTranscript(
    req.user!.sub,
    String(req.params.id),
    String(req.query.format ?? "txt")
  );
  res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
  if (result.isJson) {
    res.json(result.payload);
    return;
  }
  res.setHeader("Content-Type", result.contentType);
  res.send(result.body);
});

router.post("/:id/transcribe", async (req, res) => {
  const result = await transcriptService.triggerTranscription(
    req.user!.sub,
    String(req.params.id),
    req
  );
  res.status(202).json(result);
});

router.post("/:id/analyze", async (req, res) => {
  const templateKey =
    req.body && typeof req.body === "object" && typeof req.body.templateKey === "string"
      ? req.body.templateKey.trim() || undefined
      : undefined;
  const result = await transcriptService.analyzeMeeting(
    req.user!.sub,
    String(req.params.id),
    templateKey
  );
  res.status(202).json(result);
});

export default router;
