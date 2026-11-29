import { prisma } from "@nudge/db";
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
      const parsedConfig =
        integration.config && typeof integration.config === "object"
          ? (integration.config as Record<string, string>)
          : null;
      const setting = {
        enabled: integration.enabled,
        webhookUrl: integration.webhookUrl,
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
  } catch {
    return null;
  }
}
