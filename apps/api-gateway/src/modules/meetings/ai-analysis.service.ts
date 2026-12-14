import { prisma } from "@motivecho/db";
import { invalidateMeetingDetailCache } from "../../core/cache.js";
import { env } from "../../core/env.js";
import { resolveTemplatePrompt } from "../workspaces/templates.presets.js";
import type { TranscriptSegmentDto } from "./transcription.service.js";

export interface AnalyzeJobPayload {
  meetingId: string;
  segments: TranscriptSegmentDto[];
}

export async function markMeetingFailed(meetingId: string): Promise<void> {
  await prisma.meeting.update({
    where: { id: meetingId },
    data: { status: "failed" },
  });
  await invalidateMeetingDetailCache(meetingId);
}

export async function runAiAnalysisAndPersist(payload: AnalyzeJobPayload): Promise<void> {
  const { meetingId, segments } = payload;
  const transcriptText = segments.map((s) => `${s.speaker}: ${s.text}`).join("\n");
  const meeting = await prisma.meeting.findUnique({
    where: { id: meetingId },
    select: {
      outputLanguage: true,
      language: true,
      templateKey: true,
      workspace: {
        select: {
          defaultLanguage: true,
          topicTrackers: {
            where: { enabled: true },
            select: { id: true, name: true, color: true, keywords: true },
          },
          summaryTemplates: {
            select: { id: true, prompt: true },
          },
        },
      },
    },
  });
  const outputLanguage =
    meeting?.outputLanguage ??
    (meeting?.language && meeting.language !== "auto"
      ? meeting.language
      : meeting?.workspace?.defaultLanguage !== "auto"
        ? meeting?.workspace?.defaultLanguage
        : undefined);
  const templatePrompt = resolveTemplatePrompt(
    meeting?.templateKey,
    meeting?.workspace?.summaryTemplates ?? []
  );
  const topicTrackers = meeting?.workspace?.topicTrackers ?? [];

  const aiResp = await fetch(`${env.AI_SERVICE_URL}/analyze`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(env.INTERNAL_SERVICE_SECRET
        ? { "x-service-token": env.INTERNAL_SERVICE_SECRET }
        : {}),
    },
    body: JSON.stringify({
      meeting_id: meetingId,
      transcript: transcriptText,
      segments,
      ...(outputLanguage ? { output_language: outputLanguage } : {}),
      ...(templatePrompt ? { template_prompt: templatePrompt } : {}),
      ...(topicTrackers.length > 0 ? { topic_trackers: topicTrackers } : {}),
    }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!aiResp.ok) {
    throw new Error(`AI service returned ${aiResp.status}`);
  }

  // ai-service persists summary, participants, action items, and publishes ai.complete.
  await invalidateMeetingDetailCache(meetingId);
}
