import { Router, type Router as ExpressRouter } from "express";
import { authMiddleware } from "../middleware/auth.js";
import crudRouter from "./workspaces/crud.js";
import membersRouter from "./workspaces/members.js";

const router: ExpressRouter = Router();
router.use(authMiddleware);

router.use(membersRouter);
router.use(crudRouter);

export default router;
