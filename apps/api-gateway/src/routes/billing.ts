import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma } from "@nudge/db";
import { authMiddleware } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";

const router: ExpressRouter = Router();
router.use(authMiddleware);

const CheckoutSchema = z.object({
  plan: z.enum(["free", "pro", "team"]),
});

// GET /api/billing
router.get("/", async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.sub },
    select: {
      plan: true,
      subscription: true,
    },
  });

  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  res.json({ plan: user.plan, subscription: user.subscription });
});

// POST /api/billing/checkout
router.post("/checkout", validateBody(CheckoutSchema), async (req, res) => {
  const { plan } = req.body as z.infer<typeof CheckoutSchema>;
  const dodoCheckoutUrl = process.env.DODO_CHECKOUT_URL;

  if (dodoCheckoutUrl && plan !== "free") {
    res.json({ checkoutUrl: `${dodoCheckoutUrl}?plan=${plan}&userId=${req.user!.sub}` });
    return;
  }

  const [user, subscription] = await prisma.$transaction([
    prisma.user.update({
      where: { id: req.user!.sub },
      data: { plan },
      select: { id: true, plan: true },
    }),
    prisma.subscription.upsert({
      where: { userId: req.user!.sub },
      update: { plan, status: plan === "free" ? "inactive" : "active" },
      create: {
        userId: req.user!.sub,
        stripeCustomerId: `dodo_demo_${req.user!.sub}`,
        plan,
        status: plan === "free" ? "inactive" : "active",
      },
    }),
  ]);

  res.json({ plan: user.plan, subscription });
});

export default router;
