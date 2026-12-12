import { prisma, resolveMeetingAccess } from "@motivecho/db";
import { invalidateMeetingDetailCache } from "../../core/cache.js";
import { AppError } from "../../core/errors.js";
import { publishNatsEvent } from "../../core/nats.js";
import type { CreateActionItemInput, UpdateActionItemInput } from "./meetings.schema.js";

async function resolveWorkspaceAssignee(workspaceId: string, assigneeId: string) {
  const workspace = await prisma.workspace.findFirst({
    where: {
      id: workspaceId,
      OR: [{ ownerId: assigneeId }, { members: { some: { userId: assigneeId } } }],
    },
    select: { id: true },
  });
  if (!workspace) return null;

  return prisma.user.findUnique({
    where: { id: assigneeId },
    select: { id: true, name: true, email: true },
  });
}

async function notifyAssignee(params: {
  meetingId: string;
  assignerId: string;
  assignee: { id: string; name: string; email: string };
  actionItem: { id: string; task: string; deadline: string | null };
}) {
  const [meeting, assigner] = await Promise.all([
    prisma.meeting.findUnique({
      where: { id: params.meetingId },
      select: { title: true },
    }),
    prisma.user.findUnique({
      where: { id: params.assignerId },
      select: { name: true },
    }),
  ]);
  await publishNatsEvent("action_item.assigned", {
    actionItemId: params.actionItem.id,
    meetingId: params.meetingId,
    meetingTitle: meeting?.title ?? "Meeting",
    task: params.actionItem.task,
    deadline: params.actionItem.deadline,
    assigneeEmail: params.assignee.email,
    assigneeName: params.assignee.name,
    assignedBy: assigner?.name ?? "A teammate",
  });
}

export async function createActionItem(
  userId: string,
  meetingId: string,
  input: CreateActionItemInput
) {
  const access = await resolveMeetingAccess(userId, meetingId, "member");
  if (!access) {
    throw new AppError(404, "Meeting not found or insufficient permissions");
  }

  let assignee: { id: string; name: string; email: string } | null = null;
  if (input.assigneeId) {
    assignee = await resolveWorkspaceAssignee(access.workspaceId, input.assigneeId);
    if (!assignee) {
      throw new AppError(400, "Assignee must be a member of this workspace");
    }
  }

  const resolvedOwnerName =
    assignee && (!input.ownerName || input.ownerName === "Unassigned")
      ? assignee.name
      : input.ownerName;

  const actionItem = await prisma.actionItem.create({
    data: {
      meetingId: access.meetingId,
      task: input.task,
      ownerName: resolvedOwnerName,
      deadline: input.deadline ?? null,
      assigneeId: assignee?.id ?? null,
    },
    include: { assignee: { select: { id: true, name: true, email: true } } },
  });

  if (assignee) {
    await notifyAssignee({
      meetingId: access.meetingId,
      assignerId: userId,
      assignee,
      actionItem,
    });
  }

  await invalidateMeetingDetailCache(access.meetingId);
  return { actionItem };
}

export async function updateActionItem(
  userId: string,
  meetingId: string,
  itemId: string,
  input: UpdateActionItemInput
) {
  const access = await resolveMeetingAccess(userId, meetingId, "member");
  if (!access) {
    throw new AppError(404, "Meeting not found or insufficient permissions");
  }

  const existing = await prisma.actionItem.findFirst({
    where: { id: itemId, meetingId: access.meetingId },
  });
  if (!existing) {
    throw new AppError(404, "Action item not found");
  }

  let assignee: { id: string; name: string; email: string } | null = null;
  if (input.assigneeId) {
    assignee = await resolveWorkspaceAssignee(access.workspaceId, input.assigneeId);
    if (!assignee) {
      throw new AppError(400, "Assignee must be a member of this workspace");
    }
  }

  const resolvedOwnerName =
    input.ownerName !== undefined ? input.ownerName : assignee ? assignee.name : undefined;

  const actionItem = await prisma.actionItem.update({
    where: { id: existing.id },
    data: {
      ...(input.done !== undefined ? { done: input.done } : {}),
      ...(input.task !== undefined ? { task: input.task } : {}),
      ...(resolvedOwnerName !== undefined ? { ownerName: resolvedOwnerName } : {}),
      ...(input.deadline !== undefined ? { deadline: input.deadline } : {}),
      ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
    },
    include: { assignee: { select: { id: true, name: true, email: true } } },
  });

  if (assignee && assignee.id !== existing.assigneeId) {
    await notifyAssignee({
      meetingId: access.meetingId,
      assignerId: userId,
      assignee,
      actionItem,
    });
  }

  await invalidateMeetingDetailCache(access.meetingId);
  return { actionItem };
}

export async function deleteActionItem(userId: string, meetingId: string, itemId: string) {
  const access = await resolveMeetingAccess(userId, meetingId, "member");
  if (!access) {
    throw new AppError(404, "Meeting not found or insufficient permissions");
  }

  const existing = await prisma.actionItem.findFirst({
    where: { id: itemId, meetingId: access.meetingId },
  });
  if (!existing) {
    throw new AppError(404, "Action item not found");
  }

  await prisma.actionItem.delete({ where: { id: existing.id } });
  await invalidateMeetingDetailCache(access.meetingId);
  return { deleted: true, id: existing.id };
}
