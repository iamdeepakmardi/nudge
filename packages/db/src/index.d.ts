import { PrismaClient, type WorkspaceRole } from "@prisma/client";
export declare const prisma: PrismaClient<import("@prisma/client").Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>;
export type { WorkspaceRole };
export { encryptSecret, decryptSecret, encryptIntegrationConfig, decryptIntegrationConfig, } from "./crypto.js";
export { EMBEDDING_DIMENSIONS, DEFAULT_EMBEDDING_MODEL, formatVectorLiteral, upsertMeetingEmbeddings, searchSimilarMeetingChunks, type MeetingEmbeddingInput, type SimilarMeetingChunk, type SearchSimilarMeetingChunksOptions, type EmbeddingDbClient, } from "./embeddings.js";
export declare const WORKSPACE_ROLE_RANK: Record<WorkspaceRole, number>;
export interface WorkspaceAccessContext {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
}
/**
 * Resolves a user's effective role in a workspace (either direct owner or WorkspaceMember)
 * and enforces an optional minimum role rank.
 */
export declare function resolveWorkspaceAccess(userId: string, workspaceId?: string, minRole?: WorkspaceRole): Promise<WorkspaceAccessContext | null>;
/**
 * Resolves a user's access to a specific meeting via its workspace membership.
 */
export declare function resolveMeetingAccess(userId: string, meetingId: string, minRole?: WorkspaceRole): Promise<(WorkspaceAccessContext & {
    meetingId: string;
}) | null>;
/**
 * Idempotently creates PostgreSQL GIN indexes for full-text search on Meeting and TranscriptSegment.
 */
export declare function ensureFullTextIndexes(): Promise<void>;
//# sourceMappingURL=index.d.ts.map