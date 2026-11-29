import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma } from "@nudge/db";
import { authMiddleware } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";

const router: ExpressRouter = Router();
router.use(authMiddleware);

const PROVIDERS = ["slack", "notion"] as const;

const UpdateIntegrationSchema = z.object({
  enabled: z.boolean(),
  webhookUrl: z.string().nullable().optional(),
});

// GET /api/integrations
router.get("/", async (req, res) => {
  const workspace = await prisma.workspace.findFirst({
    where: { ownerId: req.user!.sub },
    include: { integrations: true },
  });

  if (!workspace) {
    res.status(404).json({ error: "Workspace not found" });
    return;
  }

  const byProvider = new Map(workspace.integrations.map((i) => [i.provider, i]));
  const integrations = PROVIDERS.map((provider) => {
    const existing = byProvider.get(provider);
    return (
      existing ?? {
        id: null,
        workspaceId: workspace.id,
        provider,
        enabled: false,
        webhookUrl: null,
      }
    );
  });

  res.json({ integrations });
});

// PUT /api/integrations/:provider
router.put("/:provider", validateBody(UpdateIntegrationSchema), async (req, res) => {
  const provider = String(req.params.provider);
  if (!PROVIDERS.includes(provider as (typeof PROVIDERS)[number])) {
    res.status(400).json({ error: "Unsupported integration provider" });
    return;
  }

  const workspace = await prisma.workspace.findFirst({
    where: { ownerId: req.user!.sub },
  });

  if (!workspace) {
    res.status(404).json({ error: "Workspace not found" });
    return;
  }

  const { enabled, webhookUrl } = req.body as z.infer<typeof UpdateIntegrationSchema>;

  const integration = await prisma.integration.upsert({
    where: {
      workspaceId_provider: {
        workspaceId: workspace.id,
        provider,
      },
    },
    update: {
      enabled,
      ...(webhookUrl !== undefined ? { webhookUrl } : {}),
    },
    create: {
      workspaceId: workspace.id,
      provider,
      enabled,
      webhookUrl: webhookUrl ?? null,
    },
  });

  res.json({ integration });
});

export default router;
