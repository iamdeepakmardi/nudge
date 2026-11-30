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
import { storageAdapter } from "../services/storage.service.js";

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

const VerifyEmailSchema = z.object({
  token: z.string().min(1, "Verification token is required"),
});

const UpdateMeSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.email().optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).optional(),
});

const DeleteMeSchema = z.object({
  password: z.string().min(1, "Password is required to delete your account"),
});

const USER_SELECT = {
  id: true,
  name: true,
  email: true,
  plan: true,
  emailVerified: true,
  createdAt: true,
} as const;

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

async function issueEmailVerification(user: { id: string; email: string; name: string }): Promise<string> {
  const rawToken = crypto.randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await prisma.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(rawToken),
      expiresAt,
    },
  });

  await publishNatsEvent("auth.email_verification", {
    userId: user.id,
    email: user.email,
    name: user.name,
    verificationToken: rawToken,
    expiresAt: expiresAt.toISOString(),
  });

  return rawToken;
}

router.post("/signup", validateBody(SignupSchema), async (req, res) => {
  const { name, email: rawEmail, password } = req.body as z.infer<typeof SignupSchema>;
  const email = rawEmail.trim().toLowerCase();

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
      ...USER_SELECT,
      workspaces: { select: { id: true } },
    },
  });

  if (user.workspaces[0]?.id) {
    await seedWorkspaceDemoMeetings(user.workspaces[0].id).catch(() => {});
  }

  // Auto-accept any pending workspace invites for this email
  const pendingInvites = await prisma.workspaceInvite.findMany({
    where: {
      email,
      acceptedAt: null,
      expiresAt: { gt: new Date() },
    },
  });
  if (pendingInvites.length > 0) {
    await prisma.$transaction([
      ...pendingInvites.map((inv) =>
        prisma.workspaceMember.upsert({
          where: {
            workspaceId_userId: { workspaceId: inv.workspaceId, userId: user.id },
          },
          update: { role: inv.role, invitedBy: inv.invitedBy },
          create: {
            workspaceId: inv.workspaceId,
            userId: user.id,
            role: inv.role,
            invitedBy: inv.invitedBy,
          },
        })
      ),
      prisma.workspaceInvite.updateMany({
        where: { id: { in: pendingInvites.map((i) => i.id) } },
        data: { acceptedAt: new Date() },
      }),
    ]);
  }

  const verificationToken = await issueEmailVerification(user);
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
      emailVerified: user.emailVerified,
      createdAt: user.createdAt,
    },
    ...(process.env.NODE_ENV !== "production" ? { verificationToken } : {}),
  });
});

router.post("/login", validateBody(LoginSchema), async (req, res) => {
  const { email: rawEmail, password } = req.body as z.infer<typeof LoginSchema>;
  const email = rawEmail.trim().toLowerCase();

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
      emailVerified: user.emailVerified,
      createdAt: user.createdAt,
    },
  });
});

router.post("/refresh", validateBody(RefreshSchema), async (req, res) => {
  const { refreshToken } = req.body as z.infer<typeof RefreshSchema>;
  const tokenHash = hashToken(refreshToken);

  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: { select: USER_SELECT } },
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

router.post("/verify-email", validateBody(VerifyEmailSchema), async (req, res) => {
  const { token } = req.body as z.infer<typeof VerifyEmailSchema>;
  const record = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash: hashToken(token) },
  });

  if (!record || record.usedAt || record.expiresAt < new Date()) {
    res.status(400).json({ error: "Invalid or expired verification token" });
    return;
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data: { emailVerified: true, emailVerifiedAt: new Date() },
    }),
    prisma.emailVerificationToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
  ]);

  res.json({ ok: true, verified: true });
});

router.post("/resend-verification", authMiddleware, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.sub },
    select: { id: true, email: true, name: true, emailVerified: true },
  });
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  if (user.emailVerified) {
    res.json({ ok: true, alreadyVerified: true });
    return;
  }

  const verificationToken = await issueEmailVerification(user);
  res.json({
    ok: true,
    ...(process.env.NODE_ENV !== "production" ? { verificationToken } : {}),
  });
});

router.post("/forgot-password", validateBody(ForgotPasswordSchema), async (req, res) => {
  const { email: rawEmail } = req.body as z.infer<typeof ForgotPasswordSchema>;
  const email = rawEmail.trim().toLowerCase();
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
    select: USER_SELECT,
  });
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json({ user });
});

router.patch("/me", authMiddleware, validateBody(UpdateMeSchema), async (req, res) => {
  const { name, email: rawEmail, currentPassword, newPassword } = req.body as z.infer<typeof UpdateMeSchema>;
  const email = rawEmail ? rawEmail.trim().toLowerCase() : undefined;
  const existing = await prisma.user.findUnique({ where: { id: req.user!.sub } });
  if (!existing) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  const emailChanged = Boolean(email && email !== existing.email);
  if (emailChanged && email) {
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
      ...(emailChanged && email
        ? { email, emailVerified: false, emailVerifiedAt: null }
        : {}),
      ...(passwordHash ? { passwordHash } : {}),
    },
    select: USER_SELECT,
  });

  if (emailChanged) {
    await issueEmailVerification(user).catch(() => {});
  }

  res.json({ user });
});

router.delete("/me", authMiddleware, validateBody(DeleteMeSchema), async (req, res) => {
  const { password } = req.body as z.infer<typeof DeleteMeSchema>;
  const existing = await prisma.user.findUnique({ where: { id: req.user!.sub } });
  if (!existing) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  if (!(await bcrypt.compare(password, existing.passwordHash))) {
    res.status(403).json({ error: "Incorrect password" });
    return;
  }

  const ownedMeetings = await prisma.meeting.findMany({
    where: {
      workspace: { ownerId: existing.id },
      recordingKey: { not: null },
    },
    select: { recordingKey: true },
  });

  await prisma.user.delete({ where: { id: existing.id } });

  for (const m of ownedMeetings) {
    if (m.recordingKey) {
      await storageAdapter.deleteObject(m.recordingKey).catch(() => {});
    }
  }

  res.json({ deleted: true });
});

export default router;
