import { Router, type Router as ExpressRouter } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@nudge/db";
import { authMiddleware } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { storageAdapter } from "../../services/storage.service.js";
import { USER_SELECT, issueEmailVerification } from "./tokens.js";

const router: ExpressRouter = Router();

const UpdateMeSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.email().optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).optional(),
});

const DeleteMeSchema = z.object({
  password: z.string().min(1, "Password is required to delete your account"),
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
  const { name, email: rawEmail, currentPassword, newPassword } = req.body as z.infer<
    typeof UpdateMeSchema
  >;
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
