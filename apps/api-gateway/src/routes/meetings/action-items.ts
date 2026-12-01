import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma, resolveMeetingAccess } from "@nudge/db";
import { publishNatsEvent } from "../../events/nats.js";
import { validateBody } from "../../middleware/validate.js";

const router: ExpressRouter = Router();

const CreateActionItemSchema = z.object({
  task: z.string().min(1, "Task is required"),
  ownerName: z.string().min(1).default("Unassigned"),
  deadline: z.string().optional(),
  assigneeId: z.uuid().nullable().optional(),
});

const UpdateActionItemSchema = z.object({
  done: z.boolean().optional(),
  task: z.string().min(1).optional(),
  ownerName: z.string().min(1).optional(),
  deadline: z.string().nullable().optional(),
  assigneeId: z.uuid().nullable().optional(),
});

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

router.post("/:id/action-items", validateBody(CreateActionItemSchema), async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
  }

  const { task, ownerName, deadline, assigneeId } = req.body as z.infer<
    typeof CreateActionItemSchema
  >;
  let assignee: { id: string; name: string; email: string } | null = null;
  if (assigneeId) {
    assignee = await resolveWorkspaceAssignee(access.workspaceId, assigneeId);
    if (!assignee) {
      res.status(400).json({ error: "Assignee must be a member of this workspace" });
      return;
    }
  }

  const resolvedOwnerName =
    assignee && (!ownerName || ownerName === "Unassigned") ? assignee.name : ownerName;

  const actionItem = await prisma.actionItem.create({
    data: {
      meetingId: access.meetingId,
      task,
      ownerName: resolvedOwnerName,
      deadline: deadline ?? null,
      assigneeId: assignee?.id ?? null,
    },
    include: { assignee: { select: { id: true, name: true, email: true } } },
  });

  if (assignee) {
    await notifyAssignee({
      meetingId: access.meetingId,
      assignerId: req.user!.sub,
      assignee,
      actionItem,
    });
  }

  res.status(201).json({ actionItem });
});

router.patch(
  "/:id/action-items/:itemId",
  validateBody(UpdateActionItemSchema),
  async (req, res) => {
    const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
    if (!access) {
      res.status(404).json({ error: "Meeting not found or insufficient permissions" });
      return;
    }

    const existing = await prisma.actionItem.findFirst({
      where: { id: String(req.params.itemId), meetingId: access.meetingId },
    });

    if (!existing) {
      res.status(404).json({ error: "Action item not found" });
      return;
    }

    const body = req.body as z.infer<typeof UpdateActionItemSchema>;
    let assignee: { id: string; name: string; email: string } | null = null;
    if (body.assigneeId) {
      assignee = await resolveWorkspaceAssignee(access.workspaceId, body.assigneeId);
      if (!assignee) {
        res.status(400).json({ error: "Assignee must be a member of this workspace" });
        return;
      }
    }

    const resolvedOwnerName =
      body.ownerName !== undefined ? body.ownerName : assignee ? assignee.name : undefined;

    const actionItem = await prisma.actionItem.update({
      where: { id: existing.id },
      data: {
        ...(body.done !== undefined ? { done: body.done } : {}),
        ...(body.task !== undefined ? { task: body.task } : {}),
        ...(resolvedOwnerName !== undefined ? { ownerName: resolvedOwnerName } : {}),
        ...(body.deadline !== undefined ? { deadline: body.deadline } : {}),
        ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
      },
      include: { assignee: { select: { id: true, name: true, email: true } } },
    });

    if (assignee && assignee.id !== existing.assigneeId) {
      await notifyAssignee({
        meetingId: access.meetingId,
        assignerId: req.user!.sub,
        assignee,
        actionItem,
      });
    }

    res.json({ actionItem });
  }
);

router.delete("/:id/action-items/:itemId", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
  }

  const existing = await prisma.actionItem.findFirst({
    where: { id: String(req.params.itemId), meetingId: access.meetingId },
  });

  if (!existing) {
    res.status(404).json({ error: "Action item not found" });
    return;
  }

  await prisma.actionItem.delete({ where: { id: existing.id } });
  res.json({ deleted: true, id: existing.id });
});

export default router;
