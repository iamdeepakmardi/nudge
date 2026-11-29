import crypto from "node:crypto";
import { Router, type Router as ExpressRouter } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "@nudge/db";
import { publishNatsEvent } from "../events/nats.js";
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

const RefreshSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

const LogoutSchema = z.object({
  refreshToken: z.string().optional(),
});

const ForgotPasswordSchema = z.object({
  email: z.email("Valid email is required"),
});

const ResetPasswordSchema = z.object({
  token: z.string().min(1, "Reset token is required"),
  newPassword: z.string().min(8, "Password must be at least 8 characters"),
});

const UpdateMeSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.email().optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).optional(),
});

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function signAccessToken(user: { id: string; email: string; plan: "free" | "pro" | "team" }) {
  return jwt.sign({ sub: user.id, email: user.email, plan: user.plan }, env.JWT_SECRET, {
    expiresIn: "7d",
  });
}

async function issueRefreshToken(userId: string): Promise<string> {
  const raw = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(raw);
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: { userId, tokenHash, expiresAt },
  });
  return raw;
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

  const token = signAccessToken(user);
  const refreshToken = await issueRefreshToken(user.id);
  res.status(201).json({
    token,
    refreshToken,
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

  const token = signAccessToken(user);
  const refreshToken = await issueRefreshToken(user.id);
  res.json({
    token,
    refreshToken,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      plan: user.plan,
      createdAt: user.createdAt,
    },
  });
});

router.post("/refresh", validateBody(RefreshSchema), async (req, res) => {
  const { refreshToken } = req.body as z.infer<typeof RefreshSchema>;
  const tokenHash = hashToken(refreshToken);

  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: { select: { id: true, name: true, email: true, plan: true, createdAt: true } } },
  });

  if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
    res.status(401).json({ error: "Invalid or expired refresh token" });
    return;
  }

  await prisma.refreshToken.update({
    where: { id: stored.id },
    data: { revokedAt: new Date() },
  });

  const token = signAccessToken(stored.user);
  const nextRefreshToken = await issueRefreshToken(stored.user.id);
  res.json({ token, refreshToken: nextRefreshToken, user: stored.user });
});

router.post("/logout", authMiddleware, validateBody(LogoutSchema), async (req, res) => {
  const { refreshToken } = req.body as z.infer<typeof LogoutSchema>;
  if (refreshToken) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(refreshToken), userId: req.user!.sub },
      data: { revokedAt: new Date() },
    });
  } else {
    await prisma.refreshToken.updateMany({
      where: { userId: req.user!.sub, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  res.json({ ok: true });
});

router.post("/forgot-password", validateBody(ForgotPasswordSchema), async (req, res) => {
  const { email } = req.body as z.infer<typeof ForgotPasswordSchema>;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    res.json({ ok: true });
    return;
  }

  const rawToken = crypto.randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(rawToken),
      expiresAt,
    },
  });

  await publishNatsEvent("auth.password_reset", {
    userId: user.id,
    email: user.email,
    resetToken: rawToken,
    expiresAt: expiresAt.toISOString(),
  });

  res.json({
    ok: true,
    ...(process.env.NODE_ENV !== "production" ? { resetToken: rawToken } : {}),
  });
});

router.post("/reset-password", validateBody(ResetPasswordSchema), async (req, res) => {
  const { token, newPassword } = req.body as z.infer<typeof ResetPasswordSchema>;
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(token) },
  });

  if (!record || record.usedAt || record.expiresAt < new Date()) {
    res.status(400).json({ error: "Invalid or expired reset token" });
    return;
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data: { passwordHash },
    }),
    prisma.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
    prisma.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  res.json({ ok: true });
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

router.patch("/me", authMiddleware, validateBody(UpdateMeSchema), async (req, res) => {
  const { name, email, currentPassword, newPassword } = req.body as z.infer<typeof UpdateMeSchema>;
  const existing = await prisma.user.findUnique({ where: { id: req.user!.sub } });
  if (!existing) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  if (email && email !== existing.email) {
    const taken = await prisma.user.findUnique({ where: { email } });
    if (taken) {
      res.status(409).json({ error: "Email already in use" });
      return;
    }
  }

  let passwordHash: string | undefined;
  if (newPassword) {
    if (!currentPassword || !(await bcrypt.compare(currentPassword, existing.passwordHash))) {
      res.status(400).json({ error: "Current password is incorrect" });
      return;
    }
    passwordHash = await bcrypt.hash(newPassword, 12);
  }

  const user = await prisma.user.update({
    where: { id: existing.id },
    data: {
      ...(name ? { name } : {}),
      ...(email ? { email } : {}),
      ...(passwordHash ? { passwordHash } : {}),
    },
    select: { id: true, name: true, email: true, plan: true, createdAt: true },
  });

  res.json({ user });
});

export default router;
