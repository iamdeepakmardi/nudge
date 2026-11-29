import type { BotJoinRequest } from "@nudge/types";
import { env } from "../lib/env.js";

export class BotServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
  }
}

export class BotServiceClient {
  constructor(private readonly baseUrl: string = env.BOT_SERVICE_URL) {}

  async joinMeeting(payload: BotJoinRequest) {
    const res = await fetch(`${this.baseUrl}/bots/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new BotServiceError(res.status, (data as { error?: string }).error ?? "Bot join failed");
    }
    return data;
  }

  async leaveMeeting(meetingId: string) {
    const res = await fetch(`${this.baseUrl}/bots/leave`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ meetingId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new BotServiceError(res.status, (data as { error?: string }).error ?? "Bot leave failed");
    }
    return data;
  }

  async getStatus(meetingId: string) {
    const res = await fetch(`${this.baseUrl}/bots/${encodeURIComponent(meetingId)}/status`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new BotServiceError(res.status, (data as { error?: string }).error ?? "Bot status failed");
    }
    return data;
  }
}

export const botServiceClient = new BotServiceClient();
