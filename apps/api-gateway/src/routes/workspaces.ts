import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma, resolveWorkspaceAccess } from "@nudge/db";
import { authMiddleware } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";

const router: ExpressRouter = Router();
router.use(authMiddleware);

const AddMemberSchema = z.object({
  email: z.email(),
  role: z.enum(["admin", "member", "viewer"]).default("member"),
  workspaceId: z.uuid().optional(),
});

const UpdateMemberSchema = z.object({
  role: z.enum(["admin", "member", "viewer"]),
});

// GET /api/workspaces
router.get("/", async (req, res) => {
  const workspaces = await prisma.workspace.findMany({
    where: {
      OR: [
        { ownerId: req.user!.sub },
        { members: { some: { userId: req.user!.sub } } },
      ],
    },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      members: {
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  res.json({ workspaces });
});

// POST /api/workspaces/members
router.post("/members", validateBody(AddMemberSchema), async (req, res) => {
  const { email, role, workspaceId } = req.body as z.infer<typeof AddMemberSchema>;
  const access = await resolveWorkspaceAccess(req.user!.sub, workspaceId, "admin");
  if (!access) {
    res.status(403).json({ error: "Admin or owner permission required" });
    return;
  }

  const targetUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true },
  });
  if (!targetUser) {
    res.status(404).json({ error: "No user registered with that email" });
    return;
  }

  const workspace = await prisma.workspace.findUnique({
    where: { id: access.workspaceId },
    select: { ownerId: true },
  });
  if (workspace?.ownerId === targetUser.id) {
    res.status(409).json({ error: "User is already the workspace owner" });
    return;
  }

  const member = await prisma.workspaceMember.upsert({
    where: {
      workspaceId_userId: { workspaceId: access.workspaceId, userId: targetUser.id },
    },
    update: { role, invitedBy: req.user!.sub },
    create: {
      workspaceId: access.workspaceId,
      userId: targetUser.id,
      role,
      invitedBy: req.user!.sub,
    },
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });

  res.status(201).json({ member });
});

// PATCH /api/workspaces/members/:memberId
router.patch("/members/:memberId", validateBody(UpdateMemberSchema), async (req, res) => {
  const access = await resolveWorkspaceAccess(req.user!.sub, undefined, "admin");
  if (!access) {
    res.status(403).json({ error: "Admin or owner permission required" });
    return;
  }

  const existing = await prisma.workspaceMember.findFirst({
    where: { id: String(req.params.memberId), workspaceId: access.workspaceId },
  });
  if (!existing) {
    res.status(404).json({ error: "Workspace member not found" });
    return;
  }

  const { role } = req.body as z.infer<typeof UpdateMemberSchema>;
  const member = await prisma.workspaceMember.update({
    where: { id: existing.id },
    data: { role },
    include: { user: { select: { id: true, name: true, email: true } } },
  });

  res.json({ member });
});

// DELETE /api/workspaces/members/:memberId
router.delete("/members/:memberId", async (req, res) => {
  const access = await resolveWorkspaceAccess(req.user!.sub, undefined, "admin");
  if (!access) {
    res.status(403).json({ error: "Admin or owner permission required" });
    return;
  }

  const existing = await prisma.workspaceMember.findFirst({
    where: { id: String(req.params.memberId), workspaceId: access.workspaceId },
  });
  if (!existing) {
    res.status(404).json({ error: "Workspace member not found" });
    return;
  }

  await prisma.workspaceMember.delete({ where: { id: existing.id } });
  res.json({ deleted: true });
});

export default router;
