import { prisma } from "@nudge/db";
import { env } from "../../core/env.js";
import { publishNatsEvent } from "../../core/nats.js";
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
}

export async function runAiAnalysisAndPersist(payload: AnalyzeJobPayload): Promise<void> {
  const { meetingId, segments } = payload;
  const transcriptText = segments.map((s) => `${s.speaker}: ${s.text}`).join("\n");

  const aiResp = await fetch(`${env.AI_SERVICE_URL}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      meeting_id: meetingId,
      transcript: transcriptText,
      segments,
    }),
  });

  if (!aiResp.ok) {
    throw new Error(`AI service returned ${aiResp.status}`);
  }

  const analysis = (await aiResp.json()) as {
    summary?: string[];
    decisions?: string[];
    sentiment_score?: number;
    sentiment_label?: string;
    action_items?: Array<{ owner: string; task: string; deadline: string }>;
  };

  const summaryLines = [
    ...(analysis.summary ?? []).map((s) => `• ${s}`),
    ...(analysis.decisions?.length
      ? ["", "Decisions:", ...analysis.decisions.map((d) => `• ${d}`)]
      : []),
  ].join("\n");

  const totals = new Map<string, number>();
  for (const seg of segments) {
    const dur = Math.max(1, seg.endTimeMs - seg.startTimeMs);
    totals.set(seg.speaker, (totals.get(seg.speaker) ?? 0) + dur);
  }
  const grandTotal = Array.from(totals.values()).reduce((a, b) => a + b, 0) || 1;
  const participants = Array.from(totals.entries()).map(([name, dur]) => ({
    name,
    talkPct: Math.round((dur / grandTotal) * 100),
  }));

  await prisma.$transaction([
    prisma.participant.deleteMany({ where: { meetingId } }),
    prisma.actionItem.deleteMany({ where: { meetingId } }),
    prisma.meeting.update({
      where: { id: meetingId },
      data: {
        status: "completed",
        aiSummary: summaryLines || "Meeting processed.",
        decisions: analysis.decisions ?? [],
        ...(typeof analysis.sentiment_score === "number"
          ? { sentimentScore: analysis.sentiment_score }
          : {}),
        ...(analysis.sentiment_label ? { sentimentLabel: analysis.sentiment_label } : {}),
        endedAt: new Date(),
        participants: {
          create: participants,
        },
        actionItems: {
          create: (analysis.action_items ?? []).map((item) => ({
            ownerName: item.owner,
            task: item.task,
            deadline: item.deadline,
          })),
        },
      },
    }),
  ]);

  await publishNatsEvent("ai.complete", {
    meetingId,
    summary: summaryLines || "Meeting processed.",
    decisions: analysis.decisions ?? [],
    ...(typeof analysis.sentiment_score === "number"
      ? { sentimentScore: analysis.sentiment_score }
      : {}),
    ...(analysis.sentiment_label ? { sentimentLabel: analysis.sentiment_label } : {}),
    actionItems: analysis.action_items ?? [],
    participants,
  });
}
