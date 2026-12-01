import { Router, type Router as ExpressRouter } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@nudge/db";
import { seedWorkspaceDemoMeetings } from "../../lib/seed.js";
import { authMiddleware } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import {
  USER_SELECT,
  hashToken,
  issueEmailVerification,
  issueRefreshToken,
  signAccessToken,
} from "./tokens.js";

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

export default router;
