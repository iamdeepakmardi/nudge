import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@motivecho/db";
import { AppError } from "../../core/errors.js";
import { publishNatsEvent } from "../../core/nats.js";
import { storageAdapter } from "../../core/storage.js";
import type {
  DeleteMeInput,
  ForgotPasswordInput,
  LoginInput,
  LogoutInput,
  RefreshInput,
  ResetPasswordInput,
  SignupInput,
  UpdateMeInput,
  VerifyEmailInput,
} from "./auth.schema.js";
import { seedWorkspaceDemoMeetings } from "./auth.seed.js";
import {
  USER_SELECT,
  hashToken,
  issueEmailVerification,
  issueRefreshToken,
  signAccessToken,
} from "./auth.tokens.js";

/** Returns true only when dev/test token exposure is explicitly enabled in non-staging environments. */
export function shouldExposeDevTokens(): boolean {
  const env = process.env.NODE_ENV;
  return (env === "development" || env === "test") && process.env.EXPOSE_DEV_TOKENS === "true";
}

export async function signup(input: SignupInput) {
  const email = input.email.trim().toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new AppError(409, "Email already registered");
  }

  const passwordHash = await bcrypt.hash(input.password, 12);

  const user = await prisma.user.create({
    data: {
      name: input.name,
      email,
      passwordHash,
      workspaces: {
        create: { name: `${input.name}'s Workspace` },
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

  return {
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
    ...(shouldExposeDevTokens() ? { verificationToken } : {}),
  };
}

export async function login(input: LoginInput) {
  const email = input.email.trim().toLowerCase();

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new AppError(401, "Invalid email or password");
  }

  const token = signAccessToken(user);
  const refreshToken = await issueRefreshToken(user.id);
  return {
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
  };
}

export async function refresh(input: RefreshInput) {
  const tokenHash = hashToken(input.refreshToken);

  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: { select: USER_SELECT } },
  });

  if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
    if (stored?.revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    throw new AppError(401, "Invalid or expired refresh token");
  }

  const revoked = await prisma.refreshToken.updateMany({
    where: { id: stored.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (revoked.count !== 1) {
    await prisma.refreshToken.updateMany({
      where: { userId: stored.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new AppError(401, "Invalid or expired refresh token");
  }

  const token = signAccessToken(stored.user);
  const nextRefreshToken = await issueRefreshToken(stored.user.id);
  return { token, refreshToken: nextRefreshToken, user: stored.user };
}

export async function logout(userId: string, input: LogoutInput) {
  if (input.refreshToken) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(input.refreshToken), userId },
      data: { revokedAt: new Date() },
    });
  } else {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  return { ok: true };
}

export async function getMe(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: USER_SELECT,
  });
  if (!user) {
    throw new AppError(404, "User not found");
  }
  return { user };
}

export async function updateMe(userId: string, input: UpdateMeInput) {
  const email = input.email ? input.email.trim().toLowerCase() : undefined;
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) {
    throw new AppError(404, "User not found");
  }

  const emailChanged = Boolean(email && email !== existing.email);
  if (emailChanged && email) {
    const taken = await prisma.user.findUnique({ where: { email } });
    if (taken) {
      throw new AppError(409, "Email already in use");
    }
  }

  let passwordHash: string | undefined;
  if (input.newPassword) {
    if (!input.currentPassword || !(await bcrypt.compare(input.currentPassword, existing.passwordHash))) {
      throw new AppError(400, "Current password is incorrect");
    }
    passwordHash = await bcrypt.hash(input.newPassword, 12);
  }

  const user = await prisma.user.update({
    where: { id: existing.id },
    data: {
      ...(input.name ? { name: input.name } : {}),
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

  return { user };
}

export async function deleteMe(userId: string, input: DeleteMeInput) {
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) {
    throw new AppError(404, "User not found");
  }

  if (!(await bcrypt.compare(input.password, existing.passwordHash))) {
    throw new AppError(403, "Incorrect password");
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

  return { deleted: true };
}

export async function verifyEmail(input: VerifyEmailInput) {
  const record = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash: hashToken(input.token) },
  });

  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new AppError(400, "Invalid or expired verification token");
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

  return { ok: true, verified: true };
}

export async function resendVerification(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, emailVerified: true },
  });
  if (!user) {
    throw new AppError(404, "User not found");
  }
  if (user.emailVerified) {
    return { ok: true, alreadyVerified: true };
  }

  const verificationToken = await issueEmailVerification(user);
  return {
    ok: true,
    ...(shouldExposeDevTokens() ? { verificationToken } : {}),
  };
}

export async function forgotPassword(input: ForgotPasswordInput) {
  const email = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    return { ok: true };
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

  return {
    ok: true,
    ...(shouldExposeDevTokens() ? { resetToken: rawToken } : {}),
  };
}

export async function resetPassword(input: ResetPasswordInput) {
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(input.token) },
  });

  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new AppError(400, "Invalid or expired reset token");
  }

  const passwordHash = await bcrypt.hash(input.newPassword, 12);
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

  return { ok: true };
}
