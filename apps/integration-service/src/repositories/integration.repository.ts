import { decryptIntegrationConfig, decryptSecret, prisma } from "@motivecho/db";
import { env } from "../config/env.js";
import type { WorkspaceIntegrationConfig } from "../types.js";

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
      if (integration.provider === "slack") {
        config.slack = setting;
      } else if (integration.provider === "notion") {
        config.notion = setting;
      } else if (integration.provider === "hubspot") {
        config.hubspot = setting;
      }
    }

    return config;
  } catch (err) {
    console.error("[integration-repository] failed loading workspace integrations", err);
    throw err;
  }
}
