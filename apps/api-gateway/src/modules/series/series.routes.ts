import { Router, type Router as ExpressRouter } from "express";
import { authMiddleware } from "../../core/middleware/auth.js";
import { validateBody } from "../../core/middleware/validate.js";
import {
  CreateOccurrenceSchema,
  CreateSeriesSchema,
  UpdateSeriesSchema,
  type CreateOccurrenceInput,
  type CreateSeriesInput,
  type UpdateSeriesInput,
} from "./series.schema.js";
import * as seriesService from "./series.service.js";

const router: ExpressRouter = Router();
router.use(authMiddleware);

router.post("/", validateBody(CreateSeriesSchema), async (req, res) => {
  const result = await seriesService.createSeries(req.user!.sub, req.body as CreateSeriesInput);
  res.status(201).json(result);
});

router.patch("/:seriesId", validateBody(UpdateSeriesSchema), async (req, res) => {
  const result = await seriesService.updateSeries(
    req.user!.sub,
    String(req.params.seriesId),
    req.body as UpdateSeriesInput
  );
  res.json(result);
});

router.delete("/:seriesId", async (req, res) => {
  const result = await seriesService.deleteSeries(req.user!.sub, String(req.params.seriesId));
  res.json(result);
});

router.post("/:seriesId/occurrences", validateBody(CreateOccurrenceSchema), async (req, res) => {
  const result = await seriesService.createOccurrence(
    req.user!.sub,
    String(req.params.seriesId),
    req.body as CreateOccurrenceInput
  );
  res.status(201).json(result);
});

export default router;
