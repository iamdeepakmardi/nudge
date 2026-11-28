import { Router, type Router as ExpressRouter } from "express";
import jwt from "jsonwebtoken";

const router: ExpressRouter = Router();
const JWT_SECRET = process.env.JWT_SECRET ?? "clarity-dev-secret-change-in-prod";

// Dev helper: mint a test JWT so you can test protected routes
router.post("/dev-token", (req, res) => {
  const token = jwt.sign(
    {
      sub: "11111111-1111-1111-1111-111111111111",
      email: req.body?.email ?? "deepak@clarity.ai",
      plan: "pro",
    },
    JWT_SECRET,
    { expiresIn: "1h" }
  );
  res.json({ token });
});

export default router;
