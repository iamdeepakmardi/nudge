import { z } from "zod";
import { IntegrationConfigSchema, IntegrationProviderSchema } from "@motivecho/types";

export const PROVIDERS = [
  "slack",
  "notion",
  "hubspot",
  "linear",
  "jira",
  "asana",
  "salesforce",
  "pipedrive",
  "webhook",
] as const;

export const UpdateIntegrationSchema = z.object({
  enabled: z.boolean(),
  webhookUrl: z.string().nullable().optional(),
  config: IntegrationConfigSchema.nullable().optional(),
  workspaceId: z.uuid().optional(),
});

export type IntegrationProvider = z.infer<typeof IntegrationProviderSchema>;
export type UpdateIntegrationInput = z.infer<typeof UpdateIntegrationSchema>;

export { IntegrationProviderSchema };
