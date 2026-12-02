import { Router, type Router as ExpressRouter } from "express";
import { authMiddleware } from "../../core/middleware/auth.js";
import { validateBody } from "../../core/middleware/validate.js";
import { CheckoutSchema, type CheckoutInput } from "./billing.schema.js";
import {
  cancelUserSubscription,
  createBillingPortal,
  createCheckout,
  getUserBilling,
  getUserInvoices,
  getUserUsage,
} from "./billing.service.js";

const router: ExpressRouter = Router();
router.use(authMiddleware);

router.get("/", async (req, res) => {
  const data = await getUserBilling(req.user!.sub);
  res.json(data);
});

router.post("/checkout", validateBody(CheckoutSchema), async (req, res) => {
  const { plan } = req.body as CheckoutInput;
  const data = await createCheckout(req.user!.sub, plan);
  res.json(data);
});

router.post("/portal", async (req, res) => {
  const data = await createBillingPortal(req.user!.sub);
  res.json(data);
});

router.post("/cancel", async (req, res) => {
  const data = await cancelUserSubscription(req.user!.sub);
  res.json(data);
});

router.get("/invoices", async (req, res) => {
  const data = await getUserInvoices(req.user!.sub);
  res.json(data);
});

router.get("/usage", async (req, res) => {
  const data = await getUserUsage(req.user!.sub);
  res.json(data);
});

export default router;
