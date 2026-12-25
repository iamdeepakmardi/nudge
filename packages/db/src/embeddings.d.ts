export declare const EMBEDDING_DIMENSIONS = 1536;
export declare const DEFAULT_EMBEDDING_MODEL = "text-embedding-3-small";
export interface MeetingEmbeddingInput {
    id?: string | undefined;
    chunkIndex: number;
    content: string;
    speaker?: string | null | undefined;
    startTimeMs?: number | undefined;
    endTimeMs?: number | undefined;
    metadata?: Record<string, unknown> | null | undefined;
    embedding: number[];
}
export interface SimilarMeetingChunk {
    id: string;
    meetingId: string;
    chunkIndex: number;
    content: string;
    speaker: string | null;
    startTimeMs: number;
    endTimeMs: number;
    metadata: Record<string, unknown> | null;
    model: string;
    createdAt: Date;
    score: number;
}
export interface SearchSimilarMeetingChunksOptions {
    limit?: number | undefined;
    minScore?: number | undefined;
}
export interface EmbeddingDbClient {
    $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<number>;
    $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
}
/**
 * Formats a numeric embedding array into a pgvector literal string like "[0.1,0.2,...]".
 * Validates that the vector is non-empty, matches expectedDim, and contains only finite numbers.
 */
export declare function formatVectorLiteral(values: number[], expectedDim?: number): string;
/**
 * Upserts meeting chunk embeddings using parameterized $executeRaw queries with ::vector cast.
 * Conflicts on (meetingId, chunkIndex) update content, speaker, timestamps, metadata, embedding, and model.
 */
export declare function upsertMeetingEmbeddings(db: EmbeddingDbClient, meetingId: string, chunks: MeetingEmbeddingInput[], model?: string): Promise<number>;
/**
 * Searches meeting chunk embeddings by cosine similarity (1 - ("embedding" <=> $1::vector)).
 * Returns matching chunks ordered from highest similarity score to lowest.
 */
export declare function searchSimilarMeetingChunks(db: EmbeddingDbClient, meetingId: string, queryEmbedding: number[], options?: SearchSimilarMeetingChunksOptions): Promise<SimilarMeetingChunk[]>;
//# sourceMappingURL=embeddings.d.ts.map