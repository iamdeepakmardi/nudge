import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import {
  BillingServiceError,
  cancelUserSubscription,
  createBillingPortal,
  createCheckout,
  getUserBilling,
  getUserInvoices,
  getUserUsage,
} from "../services/billing.service.js";

const router: ExpressRouter = Router();
router.use(authMiddleware);

const CheckoutSchema = z.object({
  plan: z.enum(["free", "pro", "team"]),
});

// GET /api/billing
router.get("/", async (req, res) => {
  try {
    const data = await getUserBilling(req.user!.sub);
    res.json(data);
  } catch (err) {
    if (err instanceof BillingServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// POST /api/billing/checkout
router.post("/checkout", validateBody(CheckoutSchema), async (req, res) => {
  const { plan } = req.body as z.infer<typeof CheckoutSchema>;
  try {
    const data = await createCheckout(req.user!.sub, plan);
    res.json(data);
  } catch (err) {
    if (err instanceof BillingServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// POST /api/billing/portal
router.post("/portal", async (req, res) => {
  try {
    const data = await createBillingPortal(req.user!.sub);
    res.json(data);
  } catch (err) {
    if (err instanceof BillingServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// POST /api/billing/cancel
router.post("/cancel", async (req, res) => {
  try {
    const data = await cancelUserSubscription(req.user!.sub);
    res.json(data);
  } catch (err) {
    if (err instanceof BillingServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// GET /api/billing/invoices
router.get("/invoices", async (req, res) => {
  try {
    const data = await getUserInvoices(req.user!.sub);
    res.json(data);
  } catch (err) {
    if (err instanceof BillingServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// GET /api/billing/usage
router.get("/usage", async (req, res) => {
  try {
    const data = await getUserUsage(req.user!.sub);
    res.json(data);
  } catch (err) {
    if (err instanceof BillingServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    throw err;
  }
});

export default router;
