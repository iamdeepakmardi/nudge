import { Router, type Router as ExpressRouter } from "express";
import { validateBody } from "../../core/middleware/validate.js";
import * as actionItemsService from "./action-items.service.js";
import {
  CreateActionItemSchema,
  UpdateActionItemSchema,
  type CreateActionItemInput,
  type UpdateActionItemInput,
} from "./meetings.schema.js";

const router: ExpressRouter = Router();

router.post("/:id/action-items", validateBody(CreateActionItemSchema), async (req, res) => {
  const result = await actionItemsService.createActionItem(
    req.user!.sub,
    String(req.params.id),
    req.body as CreateActionItemInput
  );
  res.status(201).json(result);
});

router.patch(
  "/:id/action-items/:itemId",
  validateBody(UpdateActionItemSchema),
  async (req, res) => {
    const result = await actionItemsService.updateActionItem(
      req.user!.sub,
      String(req.params.id),
      String(req.params.itemId),
      req.body as UpdateActionItemInput
    );
    res.json(result);
  }
);

router.delete("/:id/action-items/:itemId", async (req, res) => {
  const result = await actionItemsService.deleteActionItem(
    req.user!.sub,
    String(req.params.id),
    String(req.params.itemId)
  );
  res.json(result);
});

export default router;
