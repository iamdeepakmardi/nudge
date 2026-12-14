import { decryptIntegrationConfig, decryptSecret, prisma } from "@motivecho/db";
import { createLogger } from "@motivecho/observability";
import { env } from "../config/env.js";
import type { WorkspaceIntegrationConfig } from "../types.js";

const logger = createLogger("integration-service");

export async function getWorkspaceIntegrations(meetingId: string): Promise<WorkspaceIntegrationConfig | null> {
  if (!env.DATABASE_URL) {
    return null;
  }

  try {
    const meeting = await prisma.meeting.findUnique({
      where: { id: meetingId },
      select: {
        title: true,
        workspace: {
          select: {
            integrations: {
              select: {
                provider: true,
                enabled: true,
                webhookUrl: true,
                config: true,
              },
            },
          },
        },
      },
    });

    if (!meeting) {
      return null;
    }

    const config: WorkspaceIntegrationConfig = { title: meeting.title };
    for (const integration of meeting.workspace.integrations) {
      const parsedConfig = decryptIntegrationConfig(integration.config);
      const setting = {
        enabled: integration.enabled,
        webhookUrl: integration.webhookUrl ? decryptSecret(integration.webhookUrl) : null,
        config: parsedConfig,
      };
      const providerKey = integration.provider as keyof Omit<WorkspaceIntegrationConfig, "title">;
      if (
        providerKey === "slack" ||
        providerKey === "notion" ||
        providerKey === "hubspot" ||
        providerKey === "linear" ||
        providerKey === "jira" ||
        providerKey === "asana" ||
        providerKey === "salesforce" ||
        providerKey === "pipedrive" ||
        providerKey === "webhook"
      ) {
        config[providerKey] = setting;
      }
    }

    return config;
  } catch (err) {
    logger.error({ err, meetingId }, "failed loading workspace integrations");
    throw err;
  }
}
