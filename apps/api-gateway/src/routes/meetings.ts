import { Router, type Router as ExpressRouter } from "express";
import { authMiddleware } from "../middleware/auth.js";
import actionItemsRouter from "./meetings/action-items.js";
import botRouter from "./meetings/bot.js";
import crudRouter from "./meetings/crud.js";
import recordingRouter from "./meetings/recording.js";
import transcriptRouter from "./meetings/transcript.js";

const router: ExpressRouter = Router();

router.use(authMiddleware);

router.use(crudRouter);
router.use(botRouter);
router.use(recordingRouter);
router.use(transcriptRouter);
router.use(actionItemsRouter);

export default router;
