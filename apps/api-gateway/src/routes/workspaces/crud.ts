import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma, resolveWorkspaceAccess, WORKSPACE_ROLE_RANK } from "@nudge/db";
import { validateBody } from "../../middleware/validate.js";
import { storageAdapter } from "../../services/storage.service.js";
import { AutoJoinRuleSchema } from "@nudge/types";

const router: ExpressRouter = Router();

const CreateWorkspaceSchema = z.object({
  name: z.string().trim().min(1, "Workspace name is required").max(80),
});

const UpdateWorkspaceSchema = z.object({
  name: z.string().trim().min(1, "Workspace name is required").max(80).optional(),
  autoJoinRule: AutoJoinRuleSchema.optional(),
  botName: z.string().trim().max(80).nullable().optional(),
  botConsentMessage: z.string().trim().max(500).nullable().optional(),
});

// GET /api/workspaces
router.get("/", async (req, res) => {
  const userId = req.user!.sub;
  const workspaces = await prisma.workspace.findMany({
    where: {
      OR: [{ ownerId: userId }, { members: { some: { userId } } }],
    },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      members: {
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
        orderBy: { createdAt: "asc" },
      },
      invites: {
        where: {
          acceptedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: {
          id: true,
          email: true,
          role: true,
          expiresAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const enriched = workspaces.map((ws) => {
    const currentUserRole =
      ws.ownerId === userId
        ? ("owner" as const)
        : (ws.members.find((m) => m.userId === userId)?.role ?? ("viewer" as const));
    const canManage = WORKSPACE_ROLE_RANK[currentUserRole] >= WORKSPACE_ROLE_RANK.admin;
    return {
      ...ws,
      currentUserRole,
      invites: canManage ? ws.invites : [],
    };
  });

  res.json({ workspaces: enriched });
});

// POST /api/workspaces
router.post("/", validateBody(CreateWorkspaceSchema), async (req, res) => {
  const { name } = req.body as z.infer<typeof CreateWorkspaceSchema>;
  const workspace = await prisma.workspace.create({
    data: {
      name,
      ownerId: req.user!.sub,
    },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      members: {
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      },
    },
  });

  res.status(201).json({
    workspace: {
      ...workspace,
      currentUserRole: "owner",
      invites: [],
    },
  });
});

// PATCH /api/workspaces/:id
router.patch("/:id", validateBody(UpdateWorkspaceSchema), async (req, res) => {
  const access = await resolveWorkspaceAccess(req.user!.sub, String(req.params.id), "admin");
  if (!access) {
    res.status(403).json({ error: "Admin or owner permission required" });
    return;
  }

  const { name, autoJoinRule, botName, botConsentMessage } = req.body as z.infer<
    typeof UpdateWorkspaceSchema
  >;
  const workspace = await prisma.workspace.update({
    where: { id: access.workspaceId },
    data: {
      ...(name !== undefined ? { name } : {}),
      ...(autoJoinRule !== undefined ? { autoJoinRule } : {}),
      ...(botName !== undefined ? { botName: botName || null } : {}),
      ...(botConsentMessage !== undefined ? { botConsentMessage: botConsentMessage || null } : {}),
    },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      members: {
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      },
    },
  });

  res.json({ workspace: { ...workspace, currentUserRole: access.role } });
});

// DELETE /api/workspaces/:id
router.delete("/:id", async (req, res) => {
  const access = await resolveWorkspaceAccess(req.user!.sub, String(req.params.id), "owner");
  if (!access) {
    res.status(403).json({ error: "Owner permission required" });
    return;
  }

  const ownedCount = await prisma.workspace.count({
    where: { ownerId: req.user!.sub },
  });
  if (ownedCount <= 1) {
    res.status(400).json({ error: "Cannot delete your only workspace" });
    return;
  }

  const meetingsWithRecordings = await prisma.meeting.findMany({
    where: { workspaceId: access.workspaceId, recordingKey: { not: null } },
    select: { recordingKey: true },
  });

  await prisma.workspace.delete({ where: { id: access.workspaceId } });

  for (const m of meetingsWithRecordings) {
    if (m.recordingKey) {
      await storageAdapter.deleteObject(m.recordingKey).catch(() => {});
    }
  }

  res.json({ deleted: true, id: access.workspaceId });
});

export default router;
