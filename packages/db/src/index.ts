import { PrismaClient, type WorkspaceRole } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export type { WorkspaceRole };
export {
  encryptSecret,
  decryptSecret,
  encryptIntegrationConfig,
  decryptIntegrationConfig,
} from "./crypto.js";
export {
  EMBEDDING_DIMENSIONS,
  DEFAULT_EMBEDDING_MODEL,
  formatVectorLiteral,
  upsertMeetingEmbeddings,
  searchSimilarMeetingChunks,
  type MeetingEmbeddingInput,
  type SimilarMeetingChunk,
  type SearchSimilarMeetingChunksOptions,
  type EmbeddingDbClient,
} from "./embeddings.js";

export const WORKSPACE_ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  member: 2,
  admin: 3,
  owner: 4,
};

export interface WorkspaceAccessContext {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
}

/**
 * Resolves a user's effective role in a workspace (either direct owner or WorkspaceMember)
 * and enforces an optional minimum role rank.
 */
export async function resolveWorkspaceAccess(
  userId: string,
  workspaceId?: string,
  minRole: WorkspaceRole = "viewer"
): Promise<WorkspaceAccessContext | null> {
  const workspace = workspaceId
    ? await prisma.workspace.findFirst({
        where: {
          id: workspaceId,
          OR: [{ ownerId: userId }, { members: { some: { userId } } }],
        },
        include: {
          members: { where: { userId }, select: { role: true } },
        },
      })
    : await prisma.workspace.findFirst({
        where: {
          OR: [{ ownerId: userId }, { members: { some: { userId } } }],
        },
        include: {
          members: { where: { userId }, select: { role: true } },
        },
        orderBy: { createdAt: "asc" },
      });

  if (!workspace) return null;

  const role: WorkspaceRole =
    workspace.ownerId === userId
      ? "owner"
      : (workspace.members[0]?.role ?? "viewer");

  if (WORKSPACE_ROLE_RANK[role] < WORKSPACE_ROLE_RANK[minRole]) {
    return null;
  }

  return { workspaceId: workspace.id, userId, role };
}

/**
 * Resolves a user's access to a specific meeting via its workspace membership.
 */
export async function resolveMeetingAccess(
  userId: string,
  meetingId: string,
  minRole: WorkspaceRole = "viewer"
): Promise<(WorkspaceAccessContext & { meetingId: string }) | null> {
  const meeting = await prisma.meeting.findFirst({
    where: {
      id: meetingId,
      workspace: {
        OR: [{ ownerId: userId }, { members: { some: { userId } } }],
      },
    },
    select: {
      id: true,
      workspaceId: true,
      workspace: {
        select: {
          ownerId: true,
          members: { where: { userId }, select: { role: true } },
        },
      },
    },
  });

  if (!meeting) return null;

  const role: WorkspaceRole =
    meeting.workspace.ownerId === userId
      ? "owner"
      : (meeting.workspace.members[0]?.role ?? "viewer");

  if (WORKSPACE_ROLE_RANK[role] < WORKSPACE_ROLE_RANK[minRole]) {
    return null;
  }

  return { meetingId: meeting.id, workspaceId: meeting.workspaceId, userId, role };
}

/**
 * Idempotently creates PostgreSQL GIN indexes for full-text search on Meeting and TranscriptSegment.
 */
export async function ensureFullTextIndexes(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "Meeting_fts_gin_idx"
      ON "Meeting"
      USING GIN (to_tsvector('english', coalesce("title", '') || ' ' || coalesce("aiSummary", '')));
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "TranscriptSegment_text_gin_idx"
      ON "TranscriptSegment"
      USING GIN (to_tsvector('english', coalesce("text", '')));
  `);
}
