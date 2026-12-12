import crypto from "node:crypto";
import { prisma, resolveWorkspaceAccess, WORKSPACE_ROLE_RANK } from "@motivecho/db";
import { AppError } from "../../core/errors.js";
import { publishNatsEvent } from "../../core/nats.js";
import { storageAdapter } from "../../core/storage.js";
import { shouldExposeDevTokens } from "../auth/auth.service.js";
import type {
  AcceptInviteInput,
  AddMemberInput,
  CreateWorkspaceInput,
  UpdateMemberInput,
  UpdateWorkspaceInput,
} from "./workspaces.schema.js";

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
    throw new AppError(404, "Workspace member not found");
  }
  if (requestedWorkspaceId && requestedWorkspaceId !== existing.workspaceId) {
    throw new AppError(404, "Workspace member not found");
  }
  const access = await resolveWorkspaceAccess(userId, existing.workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }
  return existing;
}

export async function listWorkspaces(userId: string) {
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

  return { workspaces: enriched };
}

export async function createWorkspace(userId: string, input: CreateWorkspaceInput) {
  const workspace = await prisma.workspace.create({
    data: {
      name: input.name,
      ownerId: userId,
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

  return {
    workspace: {
      ...workspace,
      currentUserRole: "owner",
      invites: [],
    },
  };
}

export async function updateWorkspace(
  userId: string,
  workspaceId: string,
  input: UpdateWorkspaceInput
) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }

  const workspace = await prisma.workspace.update({
    where: { id: access.workspaceId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.autoJoinRule !== undefined ? { autoJoinRule: input.autoJoinRule } : {}),
      ...(input.botName !== undefined ? { botName: input.botName || null } : {}),
      ...(input.botConsentMessage !== undefined
        ? { botConsentMessage: input.botConsentMessage || null }
        : {}),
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

  return { workspace: { ...workspace, currentUserRole: access.role } };
}

export async function deleteWorkspace(userId: string, workspaceId: string) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "owner");
  if (!access) {
    throw new AppError(403, "Owner permission required");
  }

  const ownedCount = await prisma.workspace.count({
    where: { ownerId: userId },
  });
  if (ownedCount <= 1) {
    throw new AppError(400, "Cannot delete your only workspace");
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

  return { deleted: true, id: access.workspaceId };
}

export async function addWorkspaceMember(userId: string, input: AddMemberInput) {
  const email = input.email.trim().toLowerCase();
  const access = await resolveWorkspaceAccess(userId, input.workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }

  const [targetUser, workspace] = await Promise.all([
    prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true },
    }),
    prisma.workspace.findUnique({
      where: { id: access.workspaceId },
      select: { ownerId: true, name: true },
    }),
  ]);

  if (!targetUser) {
    const inviter = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });
    const rawToken = crypto.randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const invite = await prisma.workspaceInvite.upsert({
      where: {
        workspaceId_email: { workspaceId: access.workspaceId, email },
      },
      update: {
        role: input.role,
        tokenHash: hashToken(rawToken),
        invitedBy: userId,
        expiresAt,
        acceptedAt: null,
      },
      create: {
        workspaceId: access.workspaceId,
        email,
        role: input.role,
        tokenHash: hashToken(rawToken),
        invitedBy: userId,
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
      role: input.role,
      inviterName: inviter?.name ?? "A teammate",
      inviteToken: rawToken,
      expiresAt: expiresAt.toISOString(),
    });

    return {
      statusCode: 202 as const,
      body: {
        pending: true,
        invite,
        ...(shouldExposeDevTokens() ? { inviteToken: rawToken } : {}),
      },
    };
  }

  if (workspace?.ownerId === targetUser.id) {
    throw new AppError(409, "User is already the workspace owner");
  }

  const member = await prisma.workspaceMember.upsert({
    where: {
      workspaceId_userId: { workspaceId: access.workspaceId, userId: targetUser.id },
    },
    update: { role: input.role, invitedBy: userId },
    create: {
      workspaceId: access.workspaceId,
      userId: targetUser.id,
      role: input.role,
      invitedBy: userId,
    },
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });

  return { statusCode: 201 as const, body: { member, pending: false } };
}

export async function deleteWorkspaceInvite(userId: string, inviteId: string) {
  const invite = await prisma.workspaceInvite.findUnique({
    where: { id: inviteId },
  });
  if (!invite) {
    throw new AppError(404, "Invitation not found");
  }

  const access = await resolveWorkspaceAccess(userId, invite.workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }

  await prisma.workspaceInvite.delete({ where: { id: invite.id } });
  return { deleted: true, id: invite.id };
}

export async function acceptWorkspaceInvite(
  userId: string,
  userEmail: string,
  input: AcceptInviteInput
) {
  const invite = await prisma.workspaceInvite.findUnique({
    where: { tokenHash: hashToken(input.token) },
  });

  if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
    throw new AppError(400, "Invalid or expired invite token");
  }

  if (userEmail.toLowerCase() !== invite.email.toLowerCase()) {
    throw new AppError(403, "This invitation was sent to a different email address");
  }

  const workspace = await prisma.workspace.findUnique({
    where: { id: invite.workspaceId },
    select: { ownerId: true },
  });

  if (workspace?.ownerId === userId) {
    await prisma.workspaceInvite.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date() },
    });
    return { accepted: true, workspaceId: invite.workspaceId, role: "owner" };
  }

  await prisma.$transaction([
    prisma.workspaceMember.upsert({
      where: {
        workspaceId_userId: { workspaceId: invite.workspaceId, userId },
      },
      update: { role: invite.role, invitedBy: invite.invitedBy },
      create: {
        workspaceId: invite.workspaceId,
        userId,
        role: invite.role,
        invitedBy: invite.invitedBy,
      },
    }),
    prisma.workspaceInvite.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date() },
    }),
  ]);

  return { accepted: true, workspaceId: invite.workspaceId, role: invite.role };
}

export async function updateWorkspaceMember(
  userId: string,
  memberId: string,
  input: UpdateMemberInput,
  requestedWorkspaceId?: string
) {
  const existing = await findAuthorizedMember(userId, memberId, requestedWorkspaceId);
  const member = await prisma.workspaceMember.update({
    where: { id: existing.id },
    data: { role: input.role },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  return { member };
}

export async function deleteWorkspaceMember(
  userId: string,
  memberId: string,
  requestedWorkspaceId?: string
) {
  const existing = await findAuthorizedMember(userId, memberId, requestedWorkspaceId);
  await prisma.workspaceMember.delete({ where: { id: existing.id } });
  return { deleted: true };
}
