import type { BotStatus } from "@motivecho/types";
import { env } from "../config/env.js";

export interface BotSessionInfo {
  botId: string;
  meetingId: string;
  meetingUrl: string;
  status: BotStatus;
  provider: "recall";
  recordingUrl?: string;
  speakerTimelineUrl?: string;
  participantsUrl?: string;
}

export interface BotProvider {
  readonly name: "recall";
  joinMeeting(input: {
    meetingId: string;
    meetingUrl: string;
    botName: string;
    consentMessage?: string;
  }): Promise<BotSessionInfo>;
  leaveMeeting(botId: string, meetingId: string): Promise<BotSessionInfo>;
  getStatus(botId: string, meetingId: string): Promise<BotSessionInfo>;
}

export class RecallAiBotProvider implements BotProvider {
  readonly name = "recall" as const;

  constructor(
    private readonly apiKey: string,
    private readonly region: string
  ) {}

  private get baseUrl(): string {
    return `https://${this.region}.recall.ai/api/v1`;
  }

  private get headers(): Record<string, string> {
    return {
      Authorization: `Token ${this.apiKey}`,
      "Content-Type": "application/json",
    };
  }

  async joinMeeting(input: {
    meetingId: string;
    meetingUrl: string;
    botName: string;
    consentMessage?: string;
  }): Promise<BotSessionInfo> {
    const payload: Record<string, unknown> = {
      meeting_url: input.meetingUrl,
      bot_name: input.botName,
      metadata: { meetingId: input.meetingId },
    };
    if (input.consentMessage?.trim()) {
      payload.chat = {
        on_bot_join: {
          send_to: "everyone",
          message: input.consentMessage.trim(),
        },
      };
    }

    const res = await fetch(`${this.baseUrl}/bot/`, {
      method: "POST",
      headers: this.headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Recall.ai join failed (${res.status}): ${text}`);
    }

    const data = (await res.json()) as { id: string; status_changes?: Array<{ code: string }> };
    return {
      botId: data.id,
      meetingId: input.meetingId,
      meetingUrl: input.meetingUrl,
      status: "joining",
      provider: "recall",
    };
  }

  async leaveMeeting(botId: string, meetingId: string): Promise<BotSessionInfo> {
    const res = await fetch(`${this.baseUrl}/bot/${botId}/leave_call/`, {
      method: "POST",
      headers: this.headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok && res.status !== 404) {
      const text = await res.text();
      throw new Error(`Recall.ai leave failed (${res.status}): ${text}`);
    }
    return {
      botId,
      meetingId,
      meetingUrl: "",
      status: "leaving",
      provider: "recall",
    };
  }

  async getStatus(botId: string, meetingId: string): Promise<BotSessionInfo> {
    const res = await fetch(`${this.baseUrl}/bot/${botId}/`, {
      headers: this.headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Error(`Recall.ai status failed (${res.status})`);
    }
    const data = (await res.json()) as {
      id: string;
      meeting_url?: string | Record<string, unknown>;
      video_url?: string;
      recordings?: Array<{
        media_shortcuts?: {
          video_mixed?: { data?: { download_url?: string } };
          participant_events?: {
            data?: {
              speaker_timeline_download_url?: string;
              participants_download_url?: string;
            };
          };
        };
      }>;
      status_changes?: Array<{ code: string }>;
    };
    const latestCode = data.status_changes?.at(-1)?.code ?? "joining";
    const statusMap: Record<string, BotStatus> = {
      joining_call: "joining",
      in_waiting_room: "joining",
      in_call_not_recording: "in_call",
      in_call_recording: "recording",
      call_ended: "completed",
      done: "completed",
      fatal: "failed",
    };
    const recordingUrl =
      data.recordings?.[0]?.media_shortcuts?.video_mixed?.data?.download_url ?? data.video_url;
    const participantEvents = data.recordings?.[0]?.media_shortcuts?.participant_events?.data;
    return {
      botId: data.id,
      meetingId,
      meetingUrl: typeof data.meeting_url === "string" ? data.meeting_url : "",
      status: statusMap[latestCode] ?? "in_call",
      provider: "recall",
      recordingUrl,
      speakerTimelineUrl: participantEvents?.speaker_timeline_download_url,
      participantsUrl: participantEvents?.participants_download_url,
    };
  }
}

export function createBotProvider(): BotProvider {
  if (!env.RECALL_API_KEY) {
    throw new Error("RECALL_API_KEY is required");
  }
  return new RecallAiBotProvider(env.RECALL_API_KEY, env.RECALL_REGION);
}
