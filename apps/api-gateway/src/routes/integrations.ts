import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import {
  decryptIntegrationConfig,
  decryptSecret,
  encryptIntegrationConfig,
  encryptSecret,
  prisma,
  resolveWorkspaceAccess,
} from "@nudge/db";
import { IntegrationConfigSchema, IntegrationProviderSchema } from "@nudge/types";
import { authMiddleware } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";

const router: ExpressRouter = Router();
router.use(authMiddleware);

const PROVIDERS = ["slack", "notion", "hubspot"] as const;

const UpdateIntegrationSchema = z.object({
  enabled: z.boolean(),
  webhookUrl: z.string().nullable().optional(),
  config: IntegrationConfigSchema.nullable().optional(),
  workspaceId: z.uuid().optional(),
});

function extractWorkspaceId(req: { query: Record<string, unknown>; body?: unknown }): string | undefined {
  if (typeof req.query.workspaceId === "string" && req.query.workspaceId) {
    return req.query.workspaceId;
  }
  if (req.body && typeof req.body === "object" && "workspaceId" in req.body) {
    const bodyWorkspaceId = (req.body as { workspaceId?: unknown }).workspaceId;
    if (typeof bodyWorkspaceId === "string" && bodyWorkspaceId) {
      return bodyWorkspaceId;
    }
  }
  return undefined;
}

// GET /api/integrations
router.get("/", async (req, res) => {
  const access = await resolveWorkspaceAccess(req.user!.sub, extractWorkspaceId(req), "viewer");
  if (!access) {
    res.status(404).json({ error: "Workspace not found" });
    return;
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

  res.json({ integrations });
});

// PUT /api/integrations/:provider
router.put("/:provider", validateBody(UpdateIntegrationSchema), async (req, res) => {
  const parsedProvider = IntegrationProviderSchema.safeParse(String(req.params.provider));
  if (!parsedProvider.success) {
    res.status(400).json({ error: "Unsupported integration provider" });
    return;
  }
  const provider = parsedProvider.data;

  const { enabled, webhookUrl, config, workspaceId } = req.body as z.infer<typeof UpdateIntegrationSchema>;

  const access = await resolveWorkspaceAccess(
    req.user!.sub,
    workspaceId ?? extractWorkspaceId(req),
    "admin"
  );
  if (!access) {
    res.status(403).json({ error: "Admin or owner permission required" });
    return;
  }

  const encryptedWebhook =
    webhookUrl !== undefined
      ? webhookUrl && !webhookUrl.startsWith("v1:")
        ? encryptSecret(webhookUrl)
        : webhookUrl
      : undefined;
  const encryptedConfig = encryptIntegrationConfig(
    config as Record<string, string> | null | undefined
  );

  const integration = await prisma.integration.upsert({
    where: {
      workspaceId_provider: {
        workspaceId: access.workspaceId,
        provider,
      },
    },
    update: {
      enabled,
      ...(encryptedWebhook !== undefined ? { webhookUrl: encryptedWebhook } : {}),
      ...(encryptedConfig !== undefined ? { config: encryptedConfig } : {}),
    },
    create: {
      workspaceId: access.workspaceId,
      provider,
      enabled,
      webhookUrl: encryptedWebhook ?? null,
      ...(encryptedConfig !== undefined ? { config: encryptedConfig } : {}),
    },
  });

  res.json({
    integration: {
      ...integration,
      webhookUrl: integration.webhookUrl ? decryptSecret(integration.webhookUrl) : null,
      config: decryptIntegrationConfig(integration.config),
    },
  });
});

// POST /api/integrations/:provider/test
router.post("/:provider/test", async (req, res) => {
  const parsedProvider = IntegrationProviderSchema.safeParse(String(req.params.provider));
  if (!parsedProvider.success) {
    res.status(400).json({ error: "Unsupported integration provider" });
    return;
  }
  const provider = parsedProvider.data;

  const access = await resolveWorkspaceAccess(req.user!.sub, extractWorkspaceId(req), "admin");
  if (!access) {
    res.status(403).json({ error: "Admin or owner permission required" });
    return;
  }

  const existing = await prisma.integration.findUnique({
    where: {
      workspaceId_provider: { workspaceId: access.workspaceId, provider },
    },
  });

  if (!existing) {
    res.status(404).json({ error: "Integration not configured yet" });
    return;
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

  res.status(ok ? 200 : 400).json({ ok, message, integration: updated });
});

// DELETE /api/integrations/:provider
router.delete("/:provider", async (req, res) => {
  const parsedProvider = IntegrationProviderSchema.safeParse(String(req.params.provider));
  if (!parsedProvider.success) {
    res.status(400).json({ error: "Unsupported integration provider" });
    return;
  }
  const provider = parsedProvider.data;

  const access = await resolveWorkspaceAccess(req.user!.sub, extractWorkspaceId(req), "admin");
  if (!access) {
    res.status(403).json({ error: "Admin or owner permission required" });
    return;
  }

  await prisma.integration.deleteMany({
    where: { workspaceId: access.workspaceId, provider },
  });

  res.json({ deleted: true, provider });
});

export default router;
