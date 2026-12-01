import crypto from "node:crypto";
import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma, resolveWorkspaceAccess } from "@nudge/db";
import { publishNatsEvent } from "../../events/nats.js";
import { validateBody } from "../../middleware/validate.js";

const router: ExpressRouter = Router();

const AddMemberSchema = z.object({
  email: z.email(),
  role: z.enum(["admin", "member", "viewer"]).default("member"),
  workspaceId: z.uuid().optional(),
});

const UpdateMemberSchema = z.object({
  role: z.enum(["admin", "member", "viewer"]),
});

const AcceptInviteSchema = z.object({
  token: z.string().min(1, "Invite token is required"),
});

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

async function findAuthorizedMember(
  userId: string,
  memberId: string,
  requestedWorkspaceId?: string
) {
  const existing = await prisma.workspaceMember.findUnique({
    where: { id: memberId },
  });
  if (!existing) {
    return { status: 404 as const, error: "Workspace member not found" };
  }
  if (requestedWorkspaceId && requestedWorkspaceId !== existing.workspaceId) {
    return { status: 404 as const, error: "Workspace member not found" };
  }
  const access = await resolveWorkspaceAccess(userId, existing.workspaceId, "admin");
  if (!access) {
    return { status: 403 as const, error: "Admin or owner permission required" };
  }
  return { status: 200 as const, existing };
}

// POST /api/workspaces/members
router.post("/members", validateBody(AddMemberSchema), async (req, res) => {
  const { email: rawEmail, role, workspaceId } = req.body as z.infer<typeof AddMemberSchema>;
  const email = rawEmail.trim().toLowerCase();
  const access = await resolveWorkspaceAccess(req.user!.sub, workspaceId, "admin");
  if (!access) {
    res.status(403).json({ error: "Admin or owner permission required" });
    return;
  }

  const targetUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true },
  });

  const workspace = await prisma.workspace.findUnique({
    where: { id: access.workspaceId },
    select: { ownerId: true, name: true },
  });

  if (!targetUser) {
    const inviter = await prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { name: true },
    });
    const rawToken = crypto.randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const invite = await prisma.workspaceInvite.upsert({
      where: {
        workspaceId_email: { workspaceId: access.workspaceId, email },
      },
      update: {
        role,
        tokenHash: hashToken(rawToken),
        invitedBy: req.user!.sub,
        expiresAt,
        acceptedAt: null,
      },
      create: {
        workspaceId: access.workspaceId,
        email,
        role,
        tokenHash: hashToken(rawToken),
        invitedBy: req.user!.sub,
        expiresAt,
      },
      select: {
        id: true,
        email: true,
        role: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    await publishNatsEvent("workspace.invite", {
      workspaceId: access.workspaceId,
      workspaceName: workspace?.name ?? "Workspace",
      email,
      role,
      inviterName: inviter?.name ?? "A teammate",
      inviteToken: rawToken,
      expiresAt: expiresAt.toISOString(),
    });

    res.status(202).json({
      pending: true,
      invite,
      ...(process.env.NODE_ENV !== "production" ? { inviteToken: rawToken } : {}),
    });
    return;
  }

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

  res.status(201).json({ member, pending: false });
});

// DELETE /api/workspaces/invites/:inviteId
router.delete("/invites/:inviteId", async (req, res) => {
  const invite = await prisma.workspaceInvite.findUnique({
    where: { id: String(req.params.inviteId) },
  });
  if (!invite) {
    res.status(404).json({ error: "Invitation not found" });
    return;
  }

  const access = await resolveWorkspaceAccess(req.user!.sub, invite.workspaceId, "admin");
  if (!access) {
    res.status(403).json({ error: "Admin or owner permission required" });
    return;
  }

  await prisma.workspaceInvite.delete({ where: { id: invite.id } });
  res.json({ deleted: true, id: invite.id });
});

// POST /api/workspaces/invites/accept
router.post("/invites/accept", validateBody(AcceptInviteSchema), async (req, res) => {
  const { token } = req.body as z.infer<typeof AcceptInviteSchema>;
  const invite = await prisma.workspaceInvite.findUnique({
    where: { tokenHash: hashToken(token) },
  });

  if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
    res.status(400).json({ error: "Invalid or expired invite token" });
    return;
  }

  if (req.user!.email.toLowerCase() !== invite.email.toLowerCase()) {
    res.status(403).json({ error: "This invitation was sent to a different email address" });
    return;
  }

  const workspace = await prisma.workspace.findUnique({
    where: { id: invite.workspaceId },
    select: { ownerId: true },
  });

  if (workspace?.ownerId === req.user!.sub) {
    await prisma.workspaceInvite.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date() },
    });
    res.json({ accepted: true, workspaceId: invite.workspaceId, role: "owner" });
    return;
  }

  await prisma.$transaction([
    prisma.workspaceMember.upsert({
      where: {
        workspaceId_userId: { workspaceId: invite.workspaceId, userId: req.user!.sub },
      },
      update: { role: invite.role, invitedBy: invite.invitedBy },
      create: {
        workspaceId: invite.workspaceId,
        userId: req.user!.sub,
        role: invite.role,
        invitedBy: invite.invitedBy,
      },
    }),
    prisma.workspaceInvite.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date() },
    }),
  ]);

  res.json({ accepted: true, workspaceId: invite.workspaceId, role: invite.role });
});

// PATCH /api/workspaces/members/:memberId
router.patch("/members/:memberId", validateBody(UpdateMemberSchema), async (req, res) => {
  const requestedWorkspaceId =
    typeof req.query.workspaceId === "string" && req.query.workspaceId
      ? req.query.workspaceId
      : undefined;
  const result = await findAuthorizedMember(
    req.user!.sub,
    String(req.params.memberId),
    requestedWorkspaceId
  );
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  const { role } = req.body as z.infer<typeof UpdateMemberSchema>;
  const member = await prisma.workspaceMember.update({
    where: { id: result.existing.id },
    data: { role },
    include: { user: { select: { id: true, name: true, email: true } } },
  });

  res.json({ member });
});

// DELETE /api/workspaces/members/:memberId
router.delete("/members/:memberId", async (req, res) => {
  const requestedWorkspaceId =
    typeof req.query.workspaceId === "string" && req.query.workspaceId
      ? req.query.workspaceId
      : undefined;
  const result = await findAuthorizedMember(
    req.user!.sub,
    String(req.params.memberId),
    requestedWorkspaceId
  );
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  await prisma.workspaceMember.delete({ where: { id: result.existing.id } });
  res.json({ deleted: true });
});

export default router;
