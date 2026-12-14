import { prisma } from "@motivecho/db";
import { AppError } from "../../core/errors.js";
import type { CreateMeetingInput, UpdateMeetingInput } from "./meetings.schema.js";

const ALLOWED_STATUSES = ["scheduled", "recording", "processing", "completed", "failed"] as const;
type MeetingStatus = (typeof ALLOWED_STATUSES)[number];

/** Validates the meeting status query filter, throwing 400 on unsupported values. */
export function parseStatusFilter(rawStatus: string): "all" | MeetingStatus {
  const normalized = rawStatus.trim();
  if (!normalized || normalized === "all") {
    return "all";
  }
  if (ALLOWED_STATUSES.includes(normalized as MeetingStatus)) {
    return normalized as MeetingStatus;
  }
  throw new AppError(400, "Invalid meeting status filter");
}

export async function listMeetingsForUser(params: {
  userId: string;
  q: string;
  status: string;
  workspaceId?: string | undefined;
  page: number;
  limit: number;
}) {
  const skip = (params.page - 1) * params.limit;

  const accessibleWorkspaces = await prisma.workspace.findMany({
    where: {
      ...(params.workspaceId ? { id: params.workspaceId } : {}),
      OR: [
        { ownerId: params.userId },
        { members: { some: { userId: params.userId } } },
      ],
    },
    select: {
      id: true,
      ownerId: true,
      members: {
        where: { userId: params.userId },
        select: { role: true },
      },
    },
  });

  if (accessibleWorkspaces.length === 0) {
    return {
      meetings: [],
      pagination: {
        page: params.page,
        limit: params.limit,
        total: 0,
        totalPages: 1,
      },
    };
  }

  const roleByWorkspaceId = new Map<string, string>();
  const workspaceIds: string[] = [];
  for (const ws of accessibleWorkspaces) {
    workspaceIds.push(ws.id);
    roleByWorkspaceId.set(
      ws.id,
      ws.ownerId === params.userId ? "owner" : (ws.members[0]?.role ?? "viewer")
    );
  }

  const where = {
    workspaceId: workspaceIds.length === 1 ? workspaceIds[0]! : { in: workspaceIds },
    ...(params.status !== "all" ? { status: params.status as MeetingStatus } : {}),
    ...(params.q
      ? {
          OR: [
            { title: { contains: params.q, mode: "insensitive" as const } },
            { aiSummary: { contains: params.q, mode: "insensitive" as const } },
            {
              transcriptSegments: {
                some: { text: { contains: params.q, mode: "insensitive" as const } },
              },
            },
          ],
        }
      : {}),
  };

  const [rawMeetings, total] = await Promise.all([
    prisma.meeting.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: params.limit,
    }),
    prisma.meeting.count({ where }),
  ]);

  const meetings = rawMeetings.map((m) => ({
    ...m,
    userRole: roleByWorkspaceId.get(m.workspaceId) ?? "viewer",
  }));

  return {
    meetings,
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    },
  };
}

export async function searchMeetingsFullText(params: {
  userId: string;
  q: string;
  status: string;
  workspaceId?: string | null;
}) {
  const statusFilter = ALLOWED_STATUSES.includes(params.status as MeetingStatus)
    ? params.status
    : null;
  const workspaceId = params.workspaceId ?? null;

  return prisma.$queryRaw`
    SELECT DISTINCT ON (m.id)
      m.id,
      m.title,
      m."meetingUrl",
      m.status,
      m."createdAt",
      m."sentimentLabel",
      ts.text AS "matchedSnippet"
    FROM "Meeting" m
    JOIN "Workspace" w ON w.id = m."workspaceId"
    LEFT JOIN "WorkspaceMember" wm ON wm."workspaceId" = w.id AND wm."userId" = ${params.userId}
    LEFT JOIN "TranscriptSegment" ts ON ts."meetingId" = m.id
    WHERE (w."ownerId" = ${params.userId} OR wm."userId" IS NOT NULL)
      AND (${statusFilter === null} OR m.status::text = ${statusFilter ?? ""})
      AND (${workspaceId === null} OR m."workspaceId" = ${workspaceId ?? ""})
      AND (
        to_tsvector('english', coalesce(m.title, '') || ' ' || coalesce(m."aiSummary", ''))
          @@ plainto_tsquery('english', ${params.q})
        OR to_tsvector('english', coalesce(ts.text, ''))
          @@ plainto_tsquery('english', ${params.q})
      )
    ORDER BY
      m.id,
      CASE
        WHEN to_tsvector('english', coalesce(ts.text, '')) @@ plainto_tsquery('english', ${params.q}) THEN 0
        ELSE 1
      END,
      ts."startTimeMs" ASC
    LIMIT 50
  `;
}

export async function fetchSeriesContext(seriesId: string, currentMeetingId: string) {
  const [series, seriesOccurrences, carriedOverActionItems] = await Promise.all([
    prisma.meetingSeries.findUnique({
      where: { id: seriesId },
      select: {
        id: true,
        title: true,
        meetingUrl: true,
        daysOfWeek: true,
        timeOfDay: true,
        timezone: true,
        autoJoin: true,
        active: true,
        lastTriggeredAt: true,
      },
    }),
    prisma.meeting.findMany({
      where: { seriesId },
      select: {
        id: true,
        title: true,
        status: true,
        createdAt: true,
        startedAt: true,
        occurrenceDate: true,
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.actionItem.findMany({
      where: {
        done: false,
        meetingId: { not: currentMeetingId },
        meeting: { seriesId },
      },
      include: {
        assignee: { select: { id: true, name: true, email: true } },
        meeting: {
          select: {
            id: true,
            title: true,
            createdAt: true,
            startedAt: true,
            occurrenceDate: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  return { series, seriesOccurrences, carriedOverActionItems };
}

export async function findMeetingDetail(meetingId: string) {
  return prisma.meeting.findUnique({
    where: { id: meetingId },
    include: {
      participants: true,
      actionItems: {
        include: { assignee: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
}

export async function updateMeetingById(meetingId: string, input: UpdateMeetingInput) {
  return prisma.meeting.update({
    where: { id: meetingId },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.meetingUrl !== undefined ? { meetingUrl: input.meetingUrl } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.language !== undefined ? { language: input.language } : {}),
      ...(input.outputLanguage !== undefined ? { outputLanguage: input.outputLanguage } : {}),
    },
    include: {
      participants: true,
      actionItems: {
        include: { assignee: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
}

export async function findMeetingRecordingKey(meetingId: string) {
  return prisma.meeting.findUnique({
    where: { id: meetingId },
    select: { recordingKey: true },
  });
}

export async function deleteMeetingById(meetingId: string) {
  return prisma.meeting.delete({ where: { id: meetingId } });
}

export async function createMeetingRecord(
  workspaceId: string,
  input: Pick<CreateMeetingInput, "title" | "meetingUrl" | "language" | "outputLanguage">
) {
  return prisma.meeting.create({
    data: {
      workspaceId,
      title: input.title,
      meetingUrl: input.meetingUrl,
      ...(input.language ? { language: input.language } : {}),
      ...(input.outputLanguage !== undefined ? { outputLanguage: input.outputLanguage } : {}),
    },
  });
}

export async function findRankedSegmentsForQA(meetingId: string, question: string) {
  const ranked = await prisma.$queryRaw<
    Array<{ id: string; speaker: string; text: string; startTimeMs: number }>
  >`
    SELECT id, speaker, text, "startTimeMs"
    FROM "TranscriptSegment"
    WHERE "meetingId" = ${meetingId}
      AND to_tsvector('english', text) @@ plainto_tsquery('english', ${question})
    ORDER BY ts_rank(to_tsvector('english', text), plainto_tsquery('english', ${question})) DESC, "startTimeMs" ASC
    LIMIT 15
  `;

  if (ranked.length > 0) return ranked;

  return prisma.transcriptSegment.findMany({
    where: { meetingId },
    select: { id: true, speaker: true, text: true, startTimeMs: true },
    orderBy: { startTimeMs: "asc" },
    take: 20,
  });
}
