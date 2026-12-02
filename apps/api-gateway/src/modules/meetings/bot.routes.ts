import { Router, type Router as ExpressRouter } from "express";
import { validateBody } from "../../core/middleware/validate.js";
import * as botService from "./bot.service.js";
import { BotJoinBodySchema, type BotJoinBodyInput } from "./meetings.schema.js";

const router: ExpressRouter = Router();

router.post("/:id/bot/join", validateBody(BotJoinBodySchema), async (req, res) => {
  const result = await botService.joinMeetingBot(
    req.user!.sub,
    String(req.params.id),
    req.body as BotJoinBodyInput
  );
  res.status(202).json(result);
});

router.post("/:id/bot/leave", async (req, res) => {
  const result = await botService.leaveMeetingBot(req.user!.sub, String(req.params.id));
  res.json(result);
});

router.get("/:id/bot/status", async (req, res) => {
  const result = await botService.getMeetingBotStatus(req.user!.sub, String(req.params.id));
  res.json(result);
});

export default router;
