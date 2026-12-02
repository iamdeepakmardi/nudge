import {
  decryptIntegrationConfig,
  decryptSecret,
  encryptIntegrationConfig,
  encryptSecret,
  prisma,
  resolveWorkspaceAccess,
} from "@nudge/db";
import { AppError } from "../../core/errors.js";
import {
  IntegrationProviderSchema,
  PROVIDERS,
  type IntegrationProvider,
  type UpdateIntegrationInput,
} from "./integrations.schema.js";

function parseProvider(rawProvider: string): IntegrationProvider {
  const parsed = IntegrationProviderSchema.safeParse(rawProvider);
  if (!parsed.success) {
    throw new AppError(400, "Unsupported integration provider");
  }
  return parsed.data;
}

export async function listIntegrations(userId: string, workspaceId?: string) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "viewer");
  if (!access) {
    throw new AppError(404, "Workspace not found");
  }

  const rows = await prisma.integration.findMany({
    where: { workspaceId: access.workspaceId },
  });

  const byProvider = new Map(rows.map((i) => [i.provider, i]));
  const integrations = PROVIDERS.map((provider) => {
    const existing = byProvider.get(provider);
    if (!existing) {
      return {
        id: null,
        workspaceId: access.workspaceId,
        provider,
        enabled: false,
        webhookUrl: null,
        config: null,
        lastTestedAt: null,
        lastTestStatus: null,
      };
    }
    return {
      ...existing,
      webhookUrl: existing.webhookUrl ? decryptSecret(existing.webhookUrl) : null,
      config: decryptIntegrationConfig(existing.config),
    };
  });

  return { integrations };
}

export async function upsertIntegration(
  userId: string,
  rawProvider: string,
  input: UpdateIntegrationInput,
  queryWorkspaceId?: string
) {
  const provider = parseProvider(rawProvider);
  const access = await resolveWorkspaceAccess(
    userId,
    input.workspaceId ?? queryWorkspaceId,
    "admin"
  );
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }

  const encryptedWebhook =
    input.webhookUrl !== undefined
      ? input.webhookUrl && !input.webhookUrl.startsWith("v1:")
        ? encryptSecret(input.webhookUrl)
        : input.webhookUrl
      : undefined;
  const encryptedConfig = encryptIntegrationConfig(
    input.config as Record<string, string> | null | undefined
  );

  const integration = await prisma.integration.upsert({
    where: {
      workspaceId_provider: {
        workspaceId: access.workspaceId,
        provider,
      },
    },
    update: {
      enabled: input.enabled,
      ...(encryptedWebhook !== undefined ? { webhookUrl: encryptedWebhook } : {}),
      ...(encryptedConfig !== undefined ? { config: encryptedConfig } : {}),
    },
    create: {
      workspaceId: access.workspaceId,
      provider,
      enabled: input.enabled,
      webhookUrl: encryptedWebhook ?? null,
      ...(encryptedConfig !== undefined ? { config: encryptedConfig } : {}),
    },
  });

  return {
    integration: {
      ...integration,
      webhookUrl: integration.webhookUrl ? decryptSecret(integration.webhookUrl) : null,
      config: decryptIntegrationConfig(integration.config),
    },
  };
}

export async function testIntegration(
  userId: string,
  rawProvider: string,
  workspaceId?: string
) {
  const provider = parseProvider(rawProvider);
  const access = await resolveWorkspaceAccess(userId, workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }

  const existing = await prisma.integration.findUnique({
    where: {
      workspaceId_provider: { workspaceId: access.workspaceId, provider },
    },
  });

  if (!existing) {
    throw new AppError(404, "Integration not configured yet");
  }

  let ok = false;
  let message = "Test failed";
  const cfg = decryptIntegrationConfig(existing.config) ?? {};
  const decryptedWebhookUrl = existing.webhookUrl ? decryptSecret(existing.webhookUrl) : null;

  try {
    if (provider === "slack") {
      if (!decryptedWebhookUrl) {
        message = "Missing Slack webhook URL";
      } else {
        const resp = await fetch(decryptedWebhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: "Nudge test webhook: integration connected successfully." }),
        });
        ok = resp.ok;
        message = ok ? "Slack webhook delivered" : `Slack returned ${resp.status}`;
      }
    } else if (provider === "notion") {
      const apiKey = cfg.notionApiKey;
      const dbId = cfg.notionDatabaseId ?? decryptedWebhookUrl;
      if (!apiKey || !dbId) {
        message = "Missing Notion API Key or Database ID";
      } else {
        const resp = await fetch(`https://api.notion.com/v1/databases/${encodeURIComponent(dbId)}`, {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Notion-Version": "2022-06-28",
          },
        });
        ok = resp.ok;
        message = ok ? "Notion database reachable" : `Notion returned ${resp.status}`;
      }
    } else if (provider === "hubspot") {
      const token = cfg.hubspotAccessToken;
      if (!token) {
        message = "Missing HubSpot access token";
      } else {
        const resp = await fetch("https://api.hubapi.com/crm/v3/objects/notes?limit=1", {
          headers: { Authorization: `Bearer ${token}` },
        });
        ok = resp.ok;
        message = ok ? "HubSpot API reachable" : `HubSpot returned ${resp.status}`;
      }
    }
  } catch (err) {
    message = err instanceof Error ? err.message : "Network error during test";
  }

  const updated = await prisma.integration.update({
    where: { id: existing.id },
    data: {
      lastTestedAt: new Date(),
      lastTestStatus: ok ? "ok" : `error: ${message}`,
    },
  });

  return { ok, message, integration: updated };
}

export async function deleteIntegration(
  userId: string,
  rawProvider: string,
  workspaceId?: string
) {
  const provider = parseProvider(rawProvider);
  const access = await resolveWorkspaceAccess(userId, workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
  }

  await prisma.integration.deleteMany({
    where: { workspaceId: access.workspaceId, provider },
  });

  return { deleted: true, provider };
}
