import crypto from "node:crypto";
import net from "node:net";
import {
  decryptIntegrationConfig,
  decryptSecret,
  encryptIntegrationConfig,
  encryptSecret,
  prisma,
  resolveWorkspaceAccess,
} from "@motivecho/db";
import { AppError } from "../../core/errors.js";
import {
  IntegrationProviderSchema,
  PROVIDERS,
  type IntegrationProvider,
  type UpdateIntegrationInput,
} from "./integrations.schema.js";

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a = 0, b = 0] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return true;
  }
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    return isBlockedIpv4(host);
  }
  if (ipVersion === 6) {
    return (
      host === "::1" ||
      host === "::" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:127.") ||
      host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:169.254.") ||
      host.startsWith("::ffff:192.168.")
    );
  }
  return false;
}

/** Validates that a webhook URL is HTTPS and does not target private/internal hosts. */
export function validateWebhookUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AppError(400, "Invalid webhook URL");
  }
  if (parsed.protocol !== "https:") {
    throw new AppError(400, "Webhook URL must use HTTPS");
  }
  if (!parsed.hostname || isBlockedHostname(parsed.hostname)) {
    throw new AppError(400, "Webhook URL cannot target private or internal hosts");
  }
  return parsed.toString();
}

/** Safely decrypts an integration secret, returning null if ciphertext is invalid. */
export function safeDecryptSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return decryptSecret(value);
  } catch {
    return null;
  }
}

/** Formats an integration DB record with safely decrypted fields. */
export function maskIntegrationRecord<
  T extends { webhookUrl: string | null; config: unknown },
>(record: T) {
  return {
    ...record,
    webhookUrl: safeDecryptSecret(record.webhookUrl),
    config: decryptIntegrationConfig(record.config as Parameters<typeof decryptIntegrationConfig>[0]),
  };
}

function parseProvider(rawProvider: string): IntegrationProvider {
  const parsed = IntegrationProviderSchema.safeParse(rawProvider);
  if (!parsed.success) {
    throw new AppError(400, "Unsupported integration provider");
  }
  return parsed.data;
}

export async function listIntegrations(userId: string, workspaceId?: string) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "admin");
  if (!access) {
    throw new AppError(403, "Admin or owner permission required");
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
    return maskIntegrationRecord(existing);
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

  let validatedWebhook: string | null | undefined = input.webhookUrl;
  if (typeof input.webhookUrl === "string" && input.webhookUrl.trim().length > 0) {
    validatedWebhook = validateWebhookUrl(input.webhookUrl);
  } else if (input.webhookUrl === "") {
    validatedWebhook = null;
  }

  const encryptedWebhook =
    validatedWebhook !== undefined
      ? validatedWebhook && !validatedWebhook.startsWith("v1:")
        ? encryptSecret(validatedWebhook)
        : validatedWebhook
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
    integration: maskIntegrationRecord(integration),
  };
}

export async function testConfiguredProvider(
  provider: IntegrationProvider,
  cfg: Record<string, string>,
  decryptedWebhookUrl: string | null
): Promise<{ ok: boolean; message: string }> {
  let ok = false;
  let message = "Test failed";

  try {
    if (provider === "slack") {
      if (!decryptedWebhookUrl) {
        message = "Missing Slack webhook URL";
      } else {
        const safeUrl = validateWebhookUrl(decryptedWebhookUrl);
        const resp = await fetch(safeUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: "Motivecho test webhook: integration connected successfully." }),
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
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
          signal: AbortSignal.timeout(10_000),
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
          signal: AbortSignal.timeout(10_000),
        });
        ok = resp.ok;
        message = ok ? "HubSpot API reachable" : `HubSpot returned ${resp.status}`;
      }
    } else if (provider === "linear") {
      if (!cfg.linearApiKey) {
        message = "Missing Linear API key";
      } else {
        const resp = await fetch("https://api.linear.app/graphql", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: cfg.linearApiKey,
          },
          body: JSON.stringify({ query: "{ viewer { id } }" }),
          signal: AbortSignal.timeout(10_000),
        });
        ok = resp.ok;
        message = ok ? "Linear API reachable" : `Linear returned ${resp.status}`;
      }
    } else if (provider === "jira") {
      const baseUrl = cfg.jiraBaseUrl?.replace(/\/+$/, "");
      if (!baseUrl || !cfg.jiraEmail || !cfg.jiraApiToken) {
        message = "Missing Jira URL, email, or API token";
      } else {
        const safeBase = validateWebhookUrl(baseUrl).replace(/\/+$/, "");
        const auth = Buffer.from(`${cfg.jiraEmail}:${cfg.jiraApiToken}`).toString("base64");
        const resp = await fetch(`${safeBase}/rest/api/3/myself`, {
          headers: { Authorization: `Basic ${auth}`, Accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
        });
        ok = resp.ok;
        message = ok ? "Jira API reachable" : `Jira returned ${resp.status}`;
      }
    } else if (provider === "asana") {
      if (!cfg.asanaAccessToken) {
        message = "Missing Asana access token";
      } else {
        const resp = await fetch("https://app.asana.com/api/1.0/users/me", {
          headers: { Authorization: `Bearer ${cfg.asanaAccessToken}` },
          signal: AbortSignal.timeout(10_000),
        });
        ok = resp.ok;
        message = ok ? "Asana API reachable" : `Asana returned ${resp.status}`;
      }
    } else if (provider === "salesforce") {
      const instanceUrl = cfg.salesforceInstanceUrl?.replace(/\/+$/, "");
      if (!instanceUrl || !cfg.salesforceAccessToken) {
        message = "Missing Salesforce instance URL or access token";
      } else {
        const safeUrl = validateWebhookUrl(instanceUrl).replace(/\/+$/, "");
        const resp = await fetch(`${safeUrl}/services/data/v60.0/sobjects`, {
          headers: { Authorization: `Bearer ${cfg.salesforceAccessToken}` },
          signal: AbortSignal.timeout(10_000),
        });
        ok = resp.ok;
        message = ok ? "Salesforce API reachable" : `Salesforce returned ${resp.status}`;
      }
    } else if (provider === "pipedrive") {
      if (!cfg.pipedriveApiToken) {
        message = "Missing Pipedrive API token";
      } else {
        const resp = await fetch(
          `https://api.pipedrive.com/v1/users/me?api_token=${encodeURIComponent(cfg.pipedriveApiToken)}`,
          { signal: AbortSignal.timeout(10_000) }
        );
        ok = resp.ok;
        message = ok ? "Pipedrive API reachable" : `Pipedrive returned ${resp.status}`;
      }
    } else if (provider === "webhook") {
      if (!decryptedWebhookUrl) {
        message = "Missing Webhook URL";
      } else {
        const safeUrl = validateWebhookUrl(decryptedWebhookUrl);
        const body = JSON.stringify({
          event: "motivecho.test",
          timestamp: new Date().toISOString(),
          data: { message: "Motivecho webhook test" },
        });
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          "X-Motivecho-Event": "motivecho.test",
        };
        if (cfg.webhookSecret) {
          headers["X-Motivecho-Signature"] =
            "sha256=" +
            crypto.createHmac("sha256", cfg.webhookSecret).update(body).digest("hex");
        }
        const resp = await fetch(safeUrl, {
          method: "POST",
          headers,
          body,
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
        });
        ok = resp.ok;
        message = ok ? "Webhook delivered" : `Webhook returned ${resp.status}`;
      }
    }
  } catch (err) {
    message = err instanceof Error ? err.message : "Network error during test";
  }

  return { ok, message };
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

  const cfg = decryptIntegrationConfig(existing.config) ?? {};
  const decryptedWebhookUrl = safeDecryptSecret(existing.webhookUrl);
  const { ok, message } = await testConfiguredProvider(provider, cfg, decryptedWebhookUrl);

  const updated = await prisma.integration.update({
    where: { id: existing.id },
    data: {
      lastTestedAt: new Date(),
      lastTestStatus: ok ? "ok" : `error: ${message}`,
    },
  });

  return { ok, message, integration: maskIntegrationRecord(updated) };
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
