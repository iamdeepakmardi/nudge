import { Router, type Router as ExpressRouter } from "express";
import { validateBody } from "../../core/middleware/validate.js";
import {
  CreateMeetingSchema,
  MeetingQASchema,
  TranslateMeetingSchema,
  UpdateMeetingSchema,
  type CreateMeetingInput,
  type MeetingQAInput,
  type TranslateMeetingInput,
  type UpdateMeetingInput,
} from "./meetings.schema.js";
import { parseStatusFilter } from "./meetings.repo.js";
import * as meetingsService from "./meetings.service.js";

const router: ExpressRouter = Router();

router.get("/", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const status = parseStatusFilter(typeof req.query.status === "string" ? req.query.status : "all");
  const workspaceId =
    typeof req.query.workspaceId === "string" && req.query.workspaceId.trim()
      ? req.query.workspaceId.trim()
      : undefined;
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
  const limit = Math.min(
    50,
    Math.max(1, Number.parseInt(String(req.query.limit ?? "12"), 10) || 12)
  );

  const result = await meetingsService.listMeetings({
    userId: req.user!.sub,
    q,
    status,
    workspaceId,
    page,
    limit,
  });
  res.json(result);
});

router.get("/search", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status.trim() : "all";
  const workspaceId =
    typeof req.query.workspaceId === "string" && req.query.workspaceId.trim()
      ? req.query.workspaceId.trim()
      : null;

  const result = await meetingsService.searchMeetings({
    userId: req.user!.sub,
    q,
    status,
    workspaceId,
  });
  res.json(result);
});

router.get("/:id", async (req, res) => {
  const result = await meetingsService.getMeetingDetail(req.user!.sub, String(req.params.id));
  res.json(result);
});

router.patch("/:id", validateBody(UpdateMeetingSchema), async (req, res) => {
  const result = await meetingsService.updateMeeting(
    req.user!.sub,
    String(req.params.id),
    req.body as UpdateMeetingInput
  );
  res.json(result);
});

router.delete("/:id", async (req, res) => {
  const result = await meetingsService.deleteMeeting(req.user!.sub, String(req.params.id));
  res.json(result);
});

router.post("/", validateBody(CreateMeetingSchema), async (req, res) => {
  const result = await meetingsService.createMeeting(
    req.user!.sub,
    req.body as CreateMeetingInput
  );
  res.status(201).json(result);
});

router.post("/:id/qa", validateBody(MeetingQASchema), async (req, res) => {
  const result = await meetingsService.askMeetingQuestion(
    req.user!.sub,
    String(req.params.id),
    req.body as MeetingQAInput
  );
  res.json(result);
});

router.post("/:id/translate", validateBody(TranslateMeetingSchema), async (req, res) => {
  const result = await meetingsService.translateMeeting(
    req.user!.sub,
    String(req.params.id),
    req.body as TranslateMeetingInput
  );
  res.json(result);
});

export default router;
