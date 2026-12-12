import type { Request } from "express";
import { prisma } from "@motivecho/db";
import { invalidateMeetingDetailCache } from "../../core/cache.js";
import { isNatsConnected, publishNatsEvent } from "../../core/nats.js";
import { markMeetingFailed, runAiAnalysisAndPersist } from "./ai-analysis.service.js";
import { enqueueMeetingAnalysis } from "./meeting.queue.js";
import { requestTranscription, type TranscriptSegmentDto } from "./transcription.service.js";

export interface TranscriptionPipelineResult {
  meeting: Awaited<ReturnType<typeof prisma.meeting.findUnique>>;
  segments: TranscriptSegmentDto[];
  mode: "nats" | "bullmq" | "async-fallback";
}

export async function startMeetingTranscription(
  meeting: { id: string; meetingUrl: string; startedAt: Date | null },
  req: Request
): Promise<TranscriptionPipelineResult> {
  await prisma.meeting.update({
    where: { id: meeting.id },
    data: { status: "processing", startedAt: meeting.startedAt ?? new Date() },
  });
  await invalidateMeetingDetailCache(meeting.id);

  await publishNatsEvent("meeting.started", {
    meetingId: meeting.id,
    meetingUrl: meeting.meetingUrl,
  });

  let segments: TranscriptSegmentDto[];
  try {
    segments = await requestTranscription(meeting.id, req);
  } catch (err) {
    await markMeetingFailed(meeting.id);
    throw err;
  }

  let mode: TranscriptionPipelineResult["mode"] = "nats";

  if (!isNatsConnected()) {
    const enqueued = await enqueueMeetingAnalysis({ meetingId: meeting.id, segments });
    if (enqueued) {
      mode = "bullmq";
    } else {
      mode = "async-fallback";
      void runAiAnalysisAndPersist({ meetingId: meeting.id, segments }).catch(async () => {
        await markMeetingFailed(meeting.id).catch(() => {});
      });
    }
  }

  const updated = await prisma.meeting.findUnique({
    where: { id: meeting.id },
    include: { participants: true, actionItems: { orderBy: { createdAt: "asc" } } },
  });

  return { meeting: updated, segments, mode };
}
