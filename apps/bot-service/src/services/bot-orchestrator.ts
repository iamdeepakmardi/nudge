import type { NatsConnection } from "nats";
import { StringCodec } from "nats";
import type { Logger } from "pino";
import { prisma } from "@nudge/db";
import type { BotStatus, BotStatusPayload } from "@nudge/types";
import { env } from "../config/env.js";
import type { BotProvider, BotSessionInfo } from "../providers/bot-provider.js";

export interface BotRepository {
  updateMeetingBotState(
    meetingId: string,
    data: { botId?: string | null; botStatus: BotStatus; status?: "scheduled" | "recording" | "processing" | "completed" | "failed"; recordingUrl?: string }
  ): Promise<void>;
  getMeetingBotState(meetingId: string): Promise<{ id: string; botId: string | null; botStatus: BotStatus; meetingUrl: string; recordingUrl: string | null } | null>;
  findMeetingIdByBotId?(botId: string): Promise<string | null>;
}

export class PrismaBotRepository implements BotRepository {
  async updateMeetingBotState(
    meetingId: string,
    data: { botId?: string | null; botStatus: BotStatus; status?: "scheduled" | "recording" | "processing" | "completed" | "failed"; recordingUrl?: string }
  ): Promise<void> {
    await prisma.meeting.update({
      where: { id: meetingId },
      data: {
        ...(data.botId !== undefined ? { botId: data.botId } : {}),
        botStatus: data.botStatus,
        ...(data.status ? { status: data.status } : {}),
        ...(data.recordingUrl ? { recordingUrl: data.recordingUrl } : {}),
        ...(data.botStatus === "recording" ? { startedAt: new Date() } : {}),
        ...(data.botStatus === "completed" ? { endedAt: new Date() } : {}),
      },
    });
  }

  async getMeetingBotState(meetingId: string) {
    return prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { id: true, botId: true, botStatus: true, meetingUrl: true, recordingUrl: true },
    });
  }

  async findMeetingIdByBotId(botId: string) {
    const meeting = await prisma.meeting.findFirst({
      where: { botId },
      select: { id: true },
    });
    return meeting?.id ?? null;
  }
}

export class BotOrchestrator {
  private readonly sc = StringCodec();
  private readonly pollTimers = new Map<string, NodeJS.Timeout>();
  private readonly triggeredTranscriptions = new Set<string>();

  constructor(
    private readonly provider: BotProvider,
    private readonly repo: BotRepository,
    private readonly logger: Logger,
    private readonly getNats: () => NatsConnection | null
  ) {}

  private publishStatus(payload: BotStatusPayload) {
    const nc = this.getNats();
    if (!nc) return;
    nc.publish("bot.status", this.sc.encode(JSON.stringify(payload)));
  }

  private stopPolling(meetingId: string) {
    const timer = this.pollTimers.get(meetingId);
    if (timer) {
      clearInterval(timer);
      this.pollTimers.delete(meetingId);
    }
  }

  private startPolling(meetingId: string) {
    if (this.provider.name !== "recall" || this.pollTimers.has(meetingId)) return;
    let checks = 0;
    const maxChecks = 2880; // ~4 hours at 5s interval
    const timer = setInterval(() => {
      checks += 1;
      if (checks > maxChecks) {
        this.stopPolling(meetingId);
        return;
      }
      void this.status(meetingId)
        .then((session) => {
          if (session.status === "completed" || session.status === "failed") {
            this.stopPolling(meetingId);
          }
        })
        .catch((err) => {
          this.logger.warn({ err, meetingId }, "background Recall status poll failed");
        });
    }, 5000);
    timer.unref?.();
    this.pollTimers.set(meetingId, timer);
  }

  private async triggerTranscription(
    meetingId: string,
    recordingUrl: string,
    speakerTimelineUrl?: string,
    participantsUrl?: string
  ): Promise<void> {
    if (!recordingUrl || this.triggeredTranscriptions.has(meetingId)) return;
    this.triggeredTranscriptions.add(meetingId);
    try {
      await this.repo.updateMeetingBotState(meetingId, {
        botStatus: "completed",
        status: "processing",
      });
      const resp = await fetch(`${env.TRANSCRIPTION_SERVICE_URL}/transcribe/url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meetingId,
          recordingUrl,
          ...(speakerTimelineUrl ? { speakerTimelineUrl } : {}),
          ...(participantsUrl ? { participantsUrl } : {}),
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => "");
        this.triggeredTranscriptions.delete(meetingId);
        this.logger.warn({ meetingId, status: resp.status, errText }, "transcription /transcribe/url failed");
        await this.repo.updateMeetingBotState(meetingId, {
          botStatus: "completed",
          status: "failed",
        });
      }
    } catch (err) {
      this.triggeredTranscriptions.delete(meetingId);
      this.logger.warn({ err, meetingId }, "failed calling transcription-service for Recall recording");
    }
  }

  async join(input: { meetingId: string; meetingUrl: string; botName?: string; triggerPipeline?: boolean }): Promise<BotSessionInfo> {
    this.triggeredTranscriptions.delete(input.meetingId);
    const session = await this.provider.joinMeeting({
      meetingId: input.meetingId,
      meetingUrl: input.meetingUrl,
      botName: input.botName ?? env.BOT_DEFAULT_NAME,
    });

    await this.repo.updateMeetingBotState(input.meetingId, {
      botId: session.botId,
      botStatus: session.status,
      status: session.status === "recording" ? "recording" : "scheduled",
    });

    this.publishStatus({
      meetingId: input.meetingId,
      botId: session.botId,
      status: session.status,
    });

    if (session.status !== "completed" && session.status !== "failed") {
      this.startPolling(input.meetingId);
    }

    return session;
  }

  async leave(meetingId: string): Promise<BotSessionInfo> {
    const current = await this.repo.getMeetingBotState(meetingId);
    if (!current || !current.botId) {
      throw new Error("No active bot session for meeting");
    }

    const session = await this.provider.leaveMeeting(current.botId, meetingId);
    await this.repo.updateMeetingBotState(meetingId, {
      botStatus: session.status,
      ...(session.status === "completed" ? { status: "processing" } : {}),
    });

    this.publishStatus({
      meetingId,
      botId: current.botId,
      status: session.status,
    });

    return session;
  }

  async status(meetingId: string): Promise<BotSessionInfo> {
    const current = await this.repo.getMeetingBotState(meetingId);
    if (!current) {
      throw new Error("Meeting not found");
    }
    if (!current.botId) {
      return {
        botId: "",
        meetingId,
        meetingUrl: current.meetingUrl,
        status: current.botStatus,
        provider: this.provider.name,
        ...(current.recordingUrl ? { recordingUrl: current.recordingUrl } : {}),
      };
    }

    const session = await this.provider.getStatus(current.botId, meetingId);
    if (session.status !== current.botStatus || (session.recordingUrl && session.recordingUrl !== current.recordingUrl)) {
      await this.repo.updateMeetingBotState(meetingId, {
        botStatus: session.status,
        ...(session.status === "recording" ? { status: "recording" } : {}),
        ...(session.status === "failed" ? { status: "failed" } : {}),
        ...(session.recordingUrl ? { recordingUrl: session.recordingUrl } : {}),
      });
      this.publishStatus({
        meetingId,
        botId: current.botId,
        status: session.status,
        ...(session.recordingUrl ? { recordingUrl: session.recordingUrl } : {}),
      });
    }
    if (session.status === "completed" && session.recordingUrl) {
      this.stopPolling(meetingId);
      void this.triggerTranscription(
        meetingId,
        session.recordingUrl,
        session.speakerTimelineUrl,
        session.participantsUrl
      );
    } else if (session.status === "failed") {
      this.stopPolling(meetingId);
    }
    return session;
  }

  async handleRecallWebhook(event: {
    event?: string;
    data?: {
      bot_id?: string;
      bot?: { id?: string; metadata?: { meetingId?: string } };
      data?: { code?: string };
      meeting_metadata?: { meetingId?: string };
      video_url?: string;
      recording?: { media_shortcuts?: { video_mixed?: { data?: { download_url?: string } } } };
    };
  }) {
    const botId = event.data?.bot?.id ?? event.data?.bot_id;
    const meetingId =
      event.data?.bot?.metadata?.meetingId ??
      event.data?.meeting_metadata?.meetingId ??
      (botId && this.repo.findMeetingIdByBotId ? await this.repo.findMeetingIdByBotId(botId) : null);
    if (!botId || !meetingId) return;

    const eventSuffix = event.event?.startsWith("bot.") ? event.event.slice(4) : "";
    const code = event.data?.data?.code ?? eventSuffix;
    const statusMap: Record<string, BotStatus> = {
      joining_call: "joining",
      in_waiting_room: "joining",
      in_call_not_recording: "in_call",
      in_call_recording: "recording",
      recording_permission_allowed: "recording",
      call_ended: "completed",
      done: "completed",
      fatal: "failed",
    };
    const nextStatus = statusMap[code] ?? "in_call";

    let recordingUrl =
      event.data?.recording?.media_shortcuts?.video_mixed?.data?.download_url ??
      event.data?.video_url;
    let speakerTimelineUrl: string | undefined;
    let participantsUrl: string | undefined;

    if (nextStatus === "completed" && this.provider.name === "recall") {
      try {
        const fetched = await this.provider.getStatus(botId, meetingId);
        recordingUrl = recordingUrl ?? fetched.recordingUrl;
        speakerTimelineUrl = fetched.speakerTimelineUrl;
        participantsUrl = fetched.participantsUrl;
      } catch (err) {
        this.logger.warn({ err, meetingId, botId }, "failed fetching Recall recording metadata after webhook");
      }
    }

    await this.repo.updateMeetingBotState(meetingId, {
      botId,
      botStatus: nextStatus,
      ...(nextStatus === "recording" ? { status: "recording" } : {}),
      ...(nextStatus === "failed" ? { status: "failed" } : {}),
      ...(recordingUrl ? { recordingUrl } : {}),
    });

    this.publishStatus({
      meetingId,
      botId,
      status: nextStatus,
      ...(recordingUrl ? { recordingUrl } : {}),
    });

    if (nextStatus === "completed" && recordingUrl) {
      this.stopPolling(meetingId);
      void this.triggerTranscription(meetingId, recordingUrl, speakerTimelineUrl, participantsUrl);
    } else if (nextStatus === "failed") {
      this.stopPolling(meetingId);
    }
  }
}
