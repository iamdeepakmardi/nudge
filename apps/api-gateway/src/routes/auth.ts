import { Router, type Router as ExpressRouter } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "@nudge/db";
import { env } from "../lib/env.js";
import { seedWorkspaceDemoMeetings } from "../lib/seed.js";
import { authMiddleware } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";

const router: ExpressRouter = Router();

const SignupSchema = z.object({
  name: z.string().min(1, "Name is required"),
  email: z.email("Valid email is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

const LoginSchema = z.object({
  email: z.email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
});

function signToken(user: { id: string; email: string; plan: "free" | "pro" | "team" }) {
  return jwt.sign({ sub: user.id, email: user.email, plan: user.plan }, env.JWT_SECRET, {
    expiresIn: "7d",
  });
}

router.post("/signup", validateBody(SignupSchema), async (req, res) => {
  const { name, email, password } = req.body as z.infer<typeof SignupSchema>;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    res.status(409).json({ error: "Email already registered" });
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const user = await prisma.user.create({
    data: {
      name,
      email,
      passwordHash,
      workspaces: {
        create: { name: `${name}'s Workspace` },
      },
    },
    select: {
      id: true,
      name: true,
      email: true,
      plan: true,
      createdAt: true,
      workspaces: { select: { id: true } },
    },
  });

  if (user.workspaces[0]?.id) {
    await seedWorkspaceDemoMeetings(user.workspaces[0].id).catch(() => {});
  }

  const token = signToken(user);
  res.status(201).json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      plan: user.plan,
      createdAt: user.createdAt,
    },
  });
});

router.post("/login", validateBody(LoginSchema), async (req, res) => {
  const { email, password } = req.body as z.infer<typeof LoginSchema>;

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const token = signToken(user);
  res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      plan: user.plan,
      createdAt: user.createdAt,
    },
  });
});

router.get("/me", authMiddleware, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.sub },
    select: { id: true, name: true, email: true, plan: true, createdAt: true },
  });
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json({ user });
});

export default router;
