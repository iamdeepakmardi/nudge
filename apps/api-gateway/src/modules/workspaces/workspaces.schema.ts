import { z } from "zod";
import { AutoJoinRuleSchema } from "@motivecho/types";

export const CreateWorkspaceSchema = z.object({
  name: z.string().trim().min(1, "Workspace name is required").max(80),
});

export const UpdateWorkspaceSchema = z.object({
  name: z.string().trim().min(1, "Workspace name is required").max(80).optional(),
  autoJoinRule: AutoJoinRuleSchema.optional(),
  botName: z.string().trim().max(80).nullable().optional(),
  botConsentMessage: z.string().trim().max(500).nullable().optional(),
  defaultLanguage: z.string().trim().min(2).max(16).optional(),
});

export const AddMemberSchema = z.object({
  email: z.email(),
  role: z.enum(["admin", "member", "viewer"]).default("member"),
  workspaceId: z.uuid().optional(),
});

export const UpdateMemberSchema = z.object({
  role: z.enum(["admin", "member", "viewer"]),
});

export const AcceptInviteSchema = z.object({
  token: z.string().min(1, "Invite token is required"),
});

export const CreateTrackerSchema = z.object({
  name: z.string().trim().min(1, "Tracker name is required").max(80),
  keywords: z.array(z.string().trim().min(1)).min(1, "At least one keyword is required").max(50),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  enabled: z.boolean().optional(),
});

export const UpdateTrackerSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  keywords: z.array(z.string().trim().min(1)).min(1).max(50).optional(),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  enabled: z.boolean().optional(),
});

export const CreateTemplateSchema = z.object({
  name: z.string().trim().min(1, "Template name is required").max(80),
  description: z.string().trim().max(240).nullable().optional(),
  prompt: z.string().trim().min(1, "Template prompt is required").max(2000),
  isDefault: z.boolean().optional(),
});

export const UpdateTemplateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(240).nullable().optional(),
  prompt: z.string().trim().min(1).max(2000).optional(),
  isDefault: z.boolean().optional(),
});

export type CreateWorkspaceInput = z.infer<typeof CreateWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof UpdateWorkspaceSchema>;
export type AddMemberInput = z.infer<typeof AddMemberSchema>;
export type UpdateMemberInput = z.infer<typeof UpdateMemberSchema>;
export type AcceptInviteInput = z.infer<typeof AcceptInviteSchema>;
export type CreateTrackerInput = z.infer<typeof CreateTrackerSchema>;
export type UpdateTrackerInput = z.infer<typeof UpdateTrackerSchema>;
export type CreateTemplateInput = z.infer<typeof CreateTemplateSchema>;
export type UpdateTemplateInput = z.infer<typeof UpdateTemplateSchema>;
