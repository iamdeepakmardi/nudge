import { Router, type Router as ExpressRouter } from "express";
import { authMiddleware } from "../../core/middleware/auth.js";
import { validateBody } from "../../core/middleware/validate.js";
import {
  AcceptInviteSchema,
  AddMemberSchema,
  CreateWorkspaceSchema,
  UpdateMemberSchema,
  UpdateWorkspaceSchema,
  type AcceptInviteInput,
  type AddMemberInput,
  type CreateWorkspaceInput,
  type UpdateMemberInput,
  type UpdateWorkspaceInput,
} from "./workspaces.schema.js";
import * as workspacesService from "./workspaces.service.js";
import * as workspaceInsightsService from "./workspace-insights.service.js";
import { MeetingQASchema, type MeetingQAInput } from "../meetings/meetings.schema.js";

const router: ExpressRouter = Router();
router.use(authMiddleware);

function queryWorkspaceId(req: { query: Record<string, unknown> }): string | undefined {
  return typeof req.query.workspaceId === "string" && req.query.workspaceId
    ? req.query.workspaceId
    : undefined;
}

// Members & invites (mounted before /:id)
router.post("/members", validateBody(AddMemberSchema), async (req, res) => {
  const result = await workspacesService.addWorkspaceMember(
    req.user!.sub,
    req.body as AddMemberInput
  );
  res.status(result.statusCode).json(result.body);
});

router.delete("/invites/:inviteId", async (req, res) => {
  const result = await workspacesService.deleteWorkspaceInvite(
    req.user!.sub,
    String(req.params.inviteId)
  );
  res.json(result);
});

router.post("/invites/accept", validateBody(AcceptInviteSchema), async (req, res) => {
  const result = await workspacesService.acceptWorkspaceInvite(
    req.user!.sub,
    req.user!.email,
    req.body as AcceptInviteInput
  );
  res.json(result);
});

router.patch("/members/:memberId", validateBody(UpdateMemberSchema), async (req, res) => {
  const result = await workspacesService.updateWorkspaceMember(
    req.user!.sub,
    String(req.params.memberId),
    req.body as UpdateMemberInput,
    queryWorkspaceId(req)
  );
  res.json(result);
});

router.delete("/members/:memberId", async (req, res) => {
  const result = await workspacesService.deleteWorkspaceMember(
    req.user!.sub,
    String(req.params.memberId),
    queryWorkspaceId(req)
  );
  res.json(result);
});

// Workspace CRUD
router.get("/", async (req, res) => {
  res.json(await workspacesService.listWorkspaces(req.user!.sub));
});

router.post("/", validateBody(CreateWorkspaceSchema), async (req, res) => {
  const result = await workspacesService.createWorkspace(
    req.user!.sub,
    req.body as CreateWorkspaceInput
  );
  res.status(201).json(result);
});

router.patch("/:id", validateBody(UpdateWorkspaceSchema), async (req, res) => {
  const result = await workspacesService.updateWorkspace(
    req.user!.sub,
    String(req.params.id),
    req.body as UpdateWorkspaceInput
  );
  res.json(result);
});

router.delete("/:id", async (req, res) => {
  const result = await workspacesService.deleteWorkspace(req.user!.sub, String(req.params.id));
  res.json(result);
});

router.get("/:id/action-items", async (req, res) => {
  const rawStatus = typeof req.query.status === "string" ? req.query.status : "all";
  const status =
    rawStatus === "open" || rawStatus === "done" || rawStatus === "all" ? rawStatus : "all";
  const q = typeof req.query.q === "string" ? req.query.q : undefined;
  const result = await workspaceInsightsService.listWorkspaceActionItems(
    req.user!.sub,
    String(req.params.id),
    { status, ...(q !== undefined ? { q } : {}) }
  );
  res.json(result);
});

router.get("/:id/analytics", async (req, res) => {
  const result = await workspaceInsightsService.getWorkspaceAnalytics(
    req.user!.sub,
    String(req.params.id)
  );
  res.json(result);
});

router.post("/:id/qa", validateBody(MeetingQASchema), async (req, res) => {
  const result = await workspaceInsightsService.askWorkspaceQuestion(
    req.user!.sub,
    String(req.params.id),
    (req.body as MeetingQAInput).question
  );
  res.json(result);
});

export default router;
