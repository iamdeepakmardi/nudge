import { Router, type Router as ExpressRouter } from "express";
import { MeetingSchema } from "@clarity/types";
import { authMiddleware } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";

const router: ExpressRouter = Router();

// Protected route: requires valid JWT + valid MeetingSchema body
router.post("/", authMiddleware, validateBody(MeetingSchema), (req, res) => {
  res.status(201).json({
    createdBy: req.user?.sub,
    meeting: req.body,
  });
});

export default router;
