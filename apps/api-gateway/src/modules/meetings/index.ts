import { Router, type Router as ExpressRouter } from "express";
import { authMiddleware } from "../../core/middleware/auth.js";
import actionItemsRouter from "./action-items.routes.js";
import botRouter from "./bot.routes.js";
import meetingsRouter from "./meetings.routes.js";
import recordingRouter from "./recording.routes.js";
import transcriptRouter from "./transcript.routes.js";

const router: ExpressRouter = Router();

router.use(authMiddleware);

router.use(meetingsRouter);
router.use(botRouter);
router.use(recordingRouter);
router.use(transcriptRouter);
router.use(actionItemsRouter);

export default router;
