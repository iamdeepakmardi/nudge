import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma } from "@motivecho/db";
import { env } from "../../core/env.js";
import { publishNatsEvent } from "../../core/nats.js";

export const USER_SELECT = {
  id: true,
  name: true,
  email: true,
  plan: true,
  emailVerified: true,
  createdAt: true,
} as const;

export function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export function signAccessToken(user: { id: string; email: string; plan: "free" | "pro" | "team" }) {
  return jwt.sign({ sub: user.id, email: user.email, plan: user.plan }, env.JWT_SECRET, {
    expiresIn: "7d",
  });
}

export async function issueRefreshToken(userId: string): Promise<string> {
  const raw = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(raw);
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: { userId, tokenHash, expiresAt },
  });
  return raw;
}

export async function issueEmailVerification(user: {
  id: string;
  email: string;
  name: string;
}): Promise<string> {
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
