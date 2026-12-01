import crypto from "node:crypto";
import { Router, type Router as ExpressRouter } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@nudge/db";
import { publishNatsEvent } from "../../events/nats.js";
import { authMiddleware } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { hashToken, issueEmailVerification } from "./tokens.js";

const router: ExpressRouter = Router();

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

export default router;
