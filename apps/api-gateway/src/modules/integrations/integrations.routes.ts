import { Router, type Router as ExpressRouter } from "express";
import { authMiddleware } from "../../core/middleware/auth.js";
import { validateBody } from "../../core/middleware/validate.js";
import {
  UpdateIntegrationSchema,
  type UpdateIntegrationInput,
} from "./integrations.schema.js";
import * as integrationsService from "./integrations.service.js";

const router: ExpressRouter = Router();
router.use(authMiddleware);

function extractWorkspaceId(req: {
  query: Record<string, unknown>;
  body?: unknown;
}): string | undefined {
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

router.get("/", async (req, res) => {
  const result = await integrationsService.listIntegrations(req.user!.sub, extractWorkspaceId(req));
  res.json(result);
});

router.put("/:provider", validateBody(UpdateIntegrationSchema), async (req, res) => {
  const result = await integrationsService.upsertIntegration(
    req.user!.sub,
    String(req.params.provider),
    req.body as UpdateIntegrationInput,
    extractWorkspaceId(req)
  );
  res.json(result);
});

router.post("/:provider/test", async (req, res) => {
  const result = await integrationsService.testIntegration(
    req.user!.sub,
    String(req.params.provider),
    extractWorkspaceId(req)
  );
  res.status(result.ok ? 200 : 400).json(result);
});

router.delete("/:provider", async (req, res) => {
  const result = await integrationsService.deleteIntegration(
    req.user!.sub,
    String(req.params.provider),
    extractWorkspaceId(req)
  );
  res.json(result);
});

export default router;
