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

export type CreateWorkspaceInput = z.infer<typeof CreateWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof UpdateWorkspaceSchema>;
export type AddMemberInput = z.infer<typeof AddMemberSchema>;
export type UpdateMemberInput = z.infer<typeof UpdateMemberSchema>;
export type AcceptInviteInput = z.infer<typeof AcceptInviteSchema>;
