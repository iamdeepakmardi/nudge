import type { BotJoinRequest } from "@motivecho/types";
import { prisma, resolveMeetingAccess } from "@motivecho/db";
import { env } from "../../core/env.js";
import { AppError } from "../../core/errors.js";
import { checkUserQuota } from "../billing/billing.service.js";
import type { BotJoinBodyInput } from "./meetings.schema.js";

export class BotServiceError extends AppError {
  constructor(statusCode: number, message: string) {
    super(statusCode, message);
    this.name = "BotServiceError";
  }
}

export class BotServiceClient {
  constructor(
    private readonly baseUrl: string = env.BOT_SERVICE_URL,
    private readonly serviceSecret: string = env.INTERNAL_SERVICE_SECRET
  ) {}

  private buildHeaders(includeJson = false): Record<string, string> {
    const headers: Record<string, string> = {};
    if (includeJson) {
      headers["Content-Type"] = "application/json";
    }
    if (this.serviceSecret) {
      headers["x-service-token"] = this.serviceSecret;
    }
    return headers;
  }

  async joinMeeting(payload: BotJoinRequest) {
    let res: globalThis.Response;
    try {
      res = await fetch(`${this.baseUrl}/bots/join`, {
        method: "POST",
        headers: this.buildHeaders(true),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new BotServiceError(502, "Bot service unavailable");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new BotServiceError(res.status, (data as { error?: string }).error ?? "Bot join failed");
    }
    return data;
  }

  async leaveMeeting(meetingId: string) {
    let res: globalThis.Response;
    try {
      res = await fetch(`${this.baseUrl}/bots/leave`, {
        method: "POST",
        headers: this.buildHeaders(true),
        body: JSON.stringify({ meetingId }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new BotServiceError(502, "Bot service unavailable");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new BotServiceError(res.status, (data as { error?: string }).error ?? "Bot leave failed");
    }
    return data;
  }

  async getStatus(meetingId: string) {
    let res: globalThis.Response;
    try {
      res = await fetch(`${this.baseUrl}/bots/${encodeURIComponent(meetingId)}/status`, {
        headers: this.buildHeaders(),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new BotServiceError(502, "Bot service unavailable");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new BotServiceError(res.status, (data as { error?: string }).error ?? "Bot status failed");
    }
    return data;
  }
}

export const botServiceClient = new BotServiceClient();

export async function joinMeetingBot(
  userId: string,
  meetingId: string,
  input: BotJoinBodyInput
) {
  const access = await resolveMeetingAccess(userId, meetingId, "member");
  if (!access) {
    throw new AppError(404, "Meeting not found or insufficient permissions");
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
    throw new AppError(404, "Meeting not found");
  }

  const quota = await checkUserQuota(userId);
  if (!quota.allowed) {
    throw new AppError(402, quota.reason ?? "Quota exceeded", "QUOTA_EXCEEDED", {
      usage: quota.usage,
    });
  }

  const resolvedBotName = input.botName ?? meeting.workspace.botName ?? undefined;
  const resolvedConsentMessage =
    input.consentMessage ?? meeting.workspace.botConsentMessage ?? undefined;

  return botServiceClient.joinMeeting({
    meetingId: meeting.id,
    meetingUrl: meeting.meetingUrl,
    workspaceId: meeting.workspaceId,
    ...(resolvedBotName ? { botName: resolvedBotName } : {}),
    ...(resolvedConsentMessage ? { consentMessage: resolvedConsentMessage } : {}),
    autoRecord: true,
  });
}

export async function leaveMeetingBot(userId: string, meetingId: string) {
  const access = await resolveMeetingAccess(userId, meetingId, "member");
  if (!access) {
    throw new AppError(404, "Meeting not found or insufficient permissions");
  }
  return botServiceClient.leaveMeeting(access.meetingId);
}

export async function getMeetingBotStatus(userId: string, meetingId: string) {
  const access = await resolveMeetingAccess(userId, meetingId, "viewer");
  if (!access) {
    throw new AppError(404, "Meeting not found");
  }

  try {
    return await botServiceClient.getStatus(access.meetingId);
  } catch {
    const meeting = await prisma.meeting.findUnique({
      where: { id: access.meetingId },
      select: { id: true, botId: true, botStatus: true, recordingUrl: true },
    });
    return { session: meeting };
  }
}
