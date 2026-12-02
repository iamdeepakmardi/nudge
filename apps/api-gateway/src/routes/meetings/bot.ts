import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma, resolveMeetingAccess } from "@nudge/db";
import { validateBody } from "../../middleware/validate.js";
import { BotServiceError, botServiceClient } from "../../services/bot.service.js";
import { checkUserQuota } from "../../services/billing.service.js";

const router: ExpressRouter = Router();

const BotJoinBodySchema = z.object({
  botName: z.string().min(1).optional(),
  consentMessage: z.string().max(500).optional(),
});

// POST /api/meetings/:id/bot/join
router.post("/:id/bot/join", validateBody(BotJoinBodySchema), async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
  }

  const meeting = await prisma.meeting.findUnique({
    where: { id: access.meetingId },
    select: {
      id: true,
      meetingUrl: true,
      workspaceId: true,
      workspace: { select: { botName: true, botConsentMessage: true } },
    },
  });
  if (!meeting) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  const quota = await checkUserQuota(req.user!.sub);
  if (!quota.allowed) {
    res.status(402).json({ error: quota.reason, code: "QUOTA_EXCEEDED", usage: quota.usage });
    return;
  }

  const { botName, consentMessage } = req.body as z.infer<typeof BotJoinBodySchema>;
  const resolvedBotName = botName ?? meeting.workspace.botName ?? undefined;
  const resolvedConsentMessage = consentMessage ?? meeting.workspace.botConsentMessage ?? undefined;

  try {
    const result = await botServiceClient.joinMeeting({
      meetingId: meeting.id,
      meetingUrl: meeting.meetingUrl,
      workspaceId: meeting.workspaceId,
      ...(resolvedBotName ? { botName: resolvedBotName } : {}),
      ...(resolvedConsentMessage ? { consentMessage: resolvedConsentMessage } : {}),
      autoRecord: true,
    });
    res.status(202).json(result);
  } catch (err) {
    if (err instanceof BotServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(502).json({ error: "Bot service unavailable" });
  }
});

// POST /api/meetings/:id/bot/leave
router.post("/:id/bot/leave", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "member");
  if (!access) {
    res.status(404).json({ error: "Meeting not found or insufficient permissions" });
    return;
  }

  try {
    const result = await botServiceClient.leaveMeeting(access.meetingId);
    res.json(result);
  } catch (err) {
    if (err instanceof BotServiceError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(502).json({ error: "Bot service unavailable" });
  }
});

// GET /api/meetings/:id/bot/status
router.get("/:id/bot/status", async (req, res) => {
  const access = await resolveMeetingAccess(req.user!.sub, String(req.params.id), "viewer");
  if (!access) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  try {
    const result = await botServiceClient.getStatus(access.meetingId);
    res.json(result);
  } catch {
    const meeting = await prisma.meeting.findUnique({
      where: { id: access.meetingId },
      select: { id: true, botId: true, botStatus: true, recordingUrl: true },
    });
    res.json({ session: meeting });
  }
});

export default router;
