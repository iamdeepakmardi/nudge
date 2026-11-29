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
}

export class BotOrchestrator {
  private readonly sc = StringCodec();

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

  async join(input: { meetingId: string; meetingUrl: string; botName?: string; triggerPipeline?: boolean }): Promise<BotSessionInfo> {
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

    // When running in simulated mode and requested, kick off transcription -> AI pipeline
    if (this.provider.name === "simulated" && input.triggerPipeline !== false) {
      void this.triggerSimulatedTranscription(input.meetingId);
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
    if (session.status !== current.botStatus) {
      await this.repo.updateMeetingBotState(meetingId, {
        botStatus: session.status,
        ...(session.recordingUrl ? { recordingUrl: session.recordingUrl } : {}),
      });
      this.publishStatus({
        meetingId,
        botId: current.botId,
        status: session.status,
        ...(session.recordingUrl ? { recordingUrl: session.recordingUrl } : {}),
      });
    }
    return session;
  }

  async handleRecallWebhook(event: { event?: string; data?: { bot_id?: string; data?: { code?: string }; meeting_metadata?: { meetingId?: string }; video_url?: string } }) {
    const botId = event.data?.bot_id;
    const meetingId = event.data?.meeting_metadata?.meetingId;
    if (!botId || !meetingId) return;

    const code = event.data?.data?.code ?? "";
    const statusMap: Record<string, BotStatus> = {
      joining_call: "joining",
      in_call_not_recording: "in_call",
      in_call_recording: "recording",
      call_ended: "completed",
      done: "completed",
      fatal: "failed",
    };
    const nextStatus = statusMap[code] ?? "in_call";

    await this.repo.updateMeetingBotState(meetingId, {
      botId,
      botStatus: nextStatus,
      ...(nextStatus === "recording" ? { status: "recording" } : {}),
      ...(nextStatus === "failed" ? { status: "failed" } : {}),
      ...(event.data?.video_url ? { recordingUrl: event.data.video_url } : {}),
    });

    this.publishStatus({
      meetingId,
      botId,
      status: nextStatus,
      ...(event.data?.video_url ? { recordingUrl: event.data.video_url } : {}),
    });
  }

  private async triggerSimulatedTranscription(meetingId: string) {
    try {
      const res = await fetch(`${env.TRANSCRIPTION_SERVICE_URL}/transcribe/demo?meeting_id=${encodeURIComponent(meetingId)}`, {
        method: "POST",
      });
      if (res.ok) {
        const data = (await res.json()) as { segments?: unknown[] };
        const segments = Array.isArray(data.segments) ? data.segments : [];
        const transcript = segments
          .map((s) => {
            const seg = s as { speaker?: string; text?: string };
            return `${seg.speaker ?? "Speaker"}: ${seg.text ?? ""}`;
          })
          .join("\n");

        await fetch(`${env.AI_SERVICE_URL}/analyze`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ meeting_id: meetingId, transcript, segments }),
        });

        await this.repo.updateMeetingBotState(meetingId, {
          botStatus: "completed",
        });
        this.publishStatus({
          meetingId,
          botId: `sim_bot_${meetingId.slice(0, 8)}`,
          status: "completed",
        });
      }
    } catch (err) {
      this.logger.warn({ err, meetingId }, "Simulated bot transcription pipeline failed");
    }
  }
}
