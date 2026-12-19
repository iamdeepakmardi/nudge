import { prisma } from "@motivecho/db";
import type { BotStatus } from "@motivecho/types";

export interface BotRepository {
  updateMeetingBotState(
    meetingId: string,
    data: {
      botId?: string | null;
      botStatus: BotStatus;
      status?: "scheduled" | "recording" | "processing" | "completed" | "failed";
      recordingUrl?: string;
    }
  ): Promise<void>;
  getMeetingBotState(meetingId: string): Promise<{
    id: string;
    botId: string | null;
    botStatus: BotStatus;
    status?: "scheduled" | "recording" | "processing" | "completed" | "failed";
    meetingUrl: string;
    recordingUrl: string | null;
  } | null>;
  findMeetingIdByBotId?(botId: string): Promise<string | null>;
}

export class PrismaBotRepository implements BotRepository {
  async updateMeetingBotState(
    meetingId: string,
    data: {
      botId?: string | null;
      botStatus: BotStatus;
      status?: "scheduled" | "recording" | "processing" | "completed" | "failed";
      recordingUrl?: string;
    }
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
      select: {
        id: true,
        botId: true,
        botStatus: true,
        status: true,
        meetingUrl: true,
        recordingUrl: true,
      },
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
