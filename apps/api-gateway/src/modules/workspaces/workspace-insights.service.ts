import { prisma, resolveWorkspaceAccess } from "@motivecho/db";
import { env } from "../../core/env.js";
import { AppError } from "../../core/errors.js";

export interface WorkspaceActionItemsFilter {
  status?: "all" | "open" | "done";
  q?: string;
}

export async function listWorkspaceActionItems(
  userId: string,
  workspaceId: string,
  filter: WorkspaceActionItemsFilter = {}
) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "viewer");
  if (!access) {
    throw new AppError(404, "Workspace not found");
  }

  const doneFilter =
    filter.status === "open" ? false : filter.status === "done" ? true : undefined;
  const search = filter.q?.trim();

  const actionItems = await prisma.actionItem.findMany({
    where: {
      meeting: { workspaceId: access.workspaceId },
      ...(doneFilter !== undefined ? { done: doneFilter } : {}),
      ...(search
        ? {
            OR: [
              { task: { contains: search, mode: "insensitive" } },
              { ownerName: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: {
      meeting: { select: { id: true, title: true, createdAt: true } },
      assignee: { select: { id: true, name: true, email: true } },
    },
    orderBy: [{ done: "asc" }, { createdAt: "desc" }],
    take: 200,
  });

  return { actionItems };
}

export async function getWorkspaceAnalytics(userId: string, workspaceId: string) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "viewer");
  if (!access) {
    throw new AppError(404, "Workspace not found");
  }

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [meetings, actionItems, speakerRows] = await Promise.all([
    prisma.meeting.findMany({
      where: { workspaceId: access.workspaceId },
      select: { status: true, startedAt: true, endedAt: true, createdAt: true },
    }),
    prisma.actionItem.findMany({
      where: { meeting: { workspaceId: access.workspaceId } },
      select: { done: true },
    }),
    prisma.$queryRaw<
      Array<{ speaker: string; segmentCount: bigint; talkTimeMs: bigint }>
    >`
      SELECT ts.speaker,
             COUNT(*)::bigint AS "segmentCount",
             COALESCE(SUM(GREATEST(ts."endTimeMs" - ts."startTimeMs", 0)), 0)::bigint AS "talkTimeMs"
      FROM "TranscriptSegment" ts
      JOIN "Meeting" m ON m.id = ts."meetingId"
      WHERE m."workspaceId" = ${access.workspaceId}
      GROUP BY ts.speaker
      ORDER BY "talkTimeMs" DESC, "segmentCount" DESC
      LIMIT 8
    `,
  ]);

  const meetingsByStatus: Record<string, number> = {};
  let totalDurationSec = 0;
  let completedMeetings = 0;
  let meetingsLast7Days = 0;

  for (const m of meetings) {
    meetingsByStatus[m.status] = (meetingsByStatus[m.status] ?? 0) + 1;
    if (m.status === "completed") completedMeetings += 1;
    if (m.startedAt && m.endedAt && m.endedAt.getTime() > m.startedAt.getTime()) {
      totalDurationSec += Math.round((m.endedAt.getTime() - m.startedAt.getTime()) / 1000);
    }
    if (m.createdAt >= sevenDaysAgo) meetingsLast7Days += 1;
  }

  const totalActionItems = actionItems.length;
  const completedActionItems = actionItems.filter((a) => a.done).length;
  const openActionItems = totalActionItems - completedActionItems;
  const completionRate =
    totalActionItems > 0 ? Math.round((completedActionItems / totalActionItems) * 100) : 0;

  return {
    analytics: {
      totalMeetings: meetings.length,
      completedMeetings,
      totalDurationSec,
      totalActionItems,
      completedActionItems,
      openActionItems,
      completionRate,
      meetingsLast7Days,
      meetingsByStatus,
      topSpeakers: speakerRows.map((row) => ({
        speaker: row.speaker,
        segmentCount: Number(row.segmentCount),
        talkTimeMs: Number(row.talkTimeMs),
      })),
    },
  };
}

export async function askWorkspaceQuestion(
  userId: string,
  workspaceId: string,
  question: string
) {
  const access = await resolveWorkspaceAccess(userId, workspaceId, "viewer");
  if (!access) {
    throw new AppError(404, "Workspace not found");
  }

  type WorkspaceSegmentRow = {
    id: string;
    meetingId: string;
    meetingTitle: string;
    speaker: string;
    text: string;
    startTimeMs: number;
  };

  let rows = await prisma.$queryRaw<WorkspaceSegmentRow[]>`
    SELECT ts.id,
           m.id AS "meetingId",
           m.title AS "meetingTitle",
           ts.speaker,
           ts.text,
           ts."startTimeMs"
    FROM "TranscriptSegment" ts
    JOIN "Meeting" m ON m.id = ts."meetingId"
    WHERE m."workspaceId" = ${access.workspaceId}
      AND to_tsvector('english', ts.text) @@ plainto_tsquery('english', ${question})
    ORDER BY ts_rank(to_tsvector('english', ts.text), plainto_tsquery('english', ${question})) DESC,
             m."createdAt" DESC,
             ts."startTimeMs" ASC
    LIMIT 20
  `;

  if (rows.length === 0) {
    rows = await prisma.$queryRaw<WorkspaceSegmentRow[]>`
      SELECT ts.id,
             m.id AS "meetingId",
             m.title AS "meetingTitle",
             ts.speaker,
             ts.text,
             ts."startTimeMs"
      FROM "TranscriptSegment" ts
      JOIN "Meeting" m ON m.id = ts."meetingId"
      WHERE m."workspaceId" = ${access.workspaceId}
      ORDER BY m."createdAt" DESC, ts."startTimeMs" ASC
      LIMIT 20
    `;
  }

  if (rows.length === 0) {
    return {
      answer: "There are no transcribed meetings in this workspace yet.",
      citations: [],
    };
  }

  const aiSegments = rows.map((r) => ({
    id: r.id,
    speaker: `[${r.meetingTitle}] ${r.speaker}`,
    text: r.text,
    startTimeMs: r.startTimeMs,
  }));

  let aiResp: Response;
  try {
    aiResp = await fetch(`${env.AI_SERVICE_URL}/qa`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.INTERNAL_SERVICE_SECRET
          ? { "x-service-token": env.INTERNAL_SERVICE_SECRET }
          : {}),
      },
      body: JSON.stringify({
        meeting_id: access.workspaceId,
        question,
        segments: aiSegments,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new AppError(502, "AI Q&A service unavailable");
  }

  if (!aiResp.ok) {
    throw new AppError(502, "AI Q&A service unavailable");
  }

  const data = (await aiResp.json()) as {
    answer: string;
    citations: Array<{ speaker: string; text: string; startTimeMs: number }>;
  };

  const enrichedCitations = (data.citations ?? []).map((c) => {
    const match = rows.find(
      (r) =>
        `[${r.meetingTitle}] ${r.speaker}` === c.speaker &&
        r.startTimeMs === c.startTimeMs
    ) ?? rows.find((r) => r.text === c.text);
    return {
      ...c,
      meetingId: match?.meetingId ?? null,
      meetingTitle: match?.meetingTitle ?? null,
    };
  });

  return {
    answer: data.answer,
    citations: enrichedCitations,
  };
}
