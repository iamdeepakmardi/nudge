import { prisma, resolveWorkspaceAccess } from "@motivecho/db";
import { AppError } from "../../core/errors.js";
import { SUMMARY_TEMPLATE_PRESETS } from "./templates.presets.js";
import type {
  CreateTemplateInput,
  CreateTrackerInput,
  UpdateTemplateInput,
  UpdateTrackerInput,
} from "./workspaces.schema.js";

export async function listTopicTrackers(userId: string, workspaceId: string) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "viewer");
  if (!access) {
    throw new AppError(404, "Workspace not found");
  }
  const trackers = await prisma.topicTracker.findMany({
    where: { workspaceId: access.workspaceId },
    orderBy: { createdAt: "asc" },
  });
  return { trackers };
}

export async function createTopicTracker(
  userId: string,
  workspaceId: string,
  input: CreateTrackerInput
) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }
  const tracker = await prisma.topicTracker.create({
    data: {
      workspaceId: access.workspaceId,
      name: input.name,
      keywords: input.keywords,
      color: input.color ?? "#f97316",
      enabled: input.enabled ?? true,
    },
  });
  return { tracker };
}

export async function updateTopicTracker(
  userId: string,
  workspaceId: string,
  trackerId: string,
  input: UpdateTrackerInput
) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }
  const existing = await prisma.topicTracker.findFirst({
    where: { id: trackerId, workspaceId: access.workspaceId },
  });
  if (!existing) {
    throw new AppError(404, "Topic tracker not found");
  }
  const tracker = await prisma.topicTracker.update({
    where: { id: trackerId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.keywords !== undefined ? { keywords: input.keywords } : {}),
      ...(input.color !== undefined ? { color: input.color } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    },
  });
  return { tracker };
}

export async function deleteTopicTracker(
  userId: string,
  workspaceId: string,
  trackerId: string
) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }
  await prisma.topicTracker.deleteMany({
    where: { id: trackerId, workspaceId: access.workspaceId },
  });
  return { deleted: true };
}

export async function listSummaryTemplates(userId: string, workspaceId: string) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "viewer");
  if (!access) {
    throw new AppError(404, "Workspace not found");
  }
  const custom = await prisma.summaryTemplate.findMany({
    where: { workspaceId: access.workspaceId },
    orderBy: { createdAt: "asc" },
  });
  return {
    presets: SUMMARY_TEMPLATE_PRESETS,
    templates: custom,
  };
}

export async function createSummaryTemplate(
  userId: string,
  workspaceId: string,
  input: CreateTemplateInput
) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }
  const template = await prisma.summaryTemplate.create({
    data: {
      workspaceId: access.workspaceId,
      name: input.name,
      description: input.description ?? null,
      prompt: input.prompt,
      isDefault: input.isDefault ?? false,
    },
  });
  return { template };
}

export async function updateSummaryTemplate(
  userId: string,
  workspaceId: string,
  templateId: string,
  input: UpdateTemplateInput
) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }
  const existing = await prisma.summaryTemplate.findFirst({
    where: { id: templateId, workspaceId: access.workspaceId },
  });
  if (!existing) {
    throw new AppError(404, "Summary template not found");
  }
  const template = await prisma.summaryTemplate.update({
    where: { id: templateId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
      ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
    },
  });
  return { template };
}

export async function deleteSummaryTemplate(
  userId: string,
  workspaceId: string,
  templateId: string
) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }
  await prisma.summaryTemplate.deleteMany({
    where: { id: templateId, workspaceId: access.workspaceId },
  });
  return { deleted: true };
}
