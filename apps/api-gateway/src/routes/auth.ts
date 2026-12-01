import { Router, type Router as ExpressRouter } from "express";
import profileRouter from "./auth/profile.js";
import sessionRouter from "./auth/session.js";
import verificationRouter from "./auth/verification.js";

const router: ExpressRouter = Router();

router.use(sessionRouter);
router.use(verificationRouter);
router.use(profileRouter);

export default router;
