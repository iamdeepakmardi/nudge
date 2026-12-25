import { randomUUID } from "node:crypto";

export const EMBEDDING_DIMENSIONS = 1536;
export const DEFAULT_EMBEDDING_MODEL = "text-embedding-3-small";

const DEFAULT_SEARCH_LIMIT = 8;
const MAX_SEARCH_LIMIT = 100;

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
export function formatVectorLiteral(
  values: number[],
  expectedDim: number = EMBEDDING_DIMENSIONS
): string {
  if (!Array.isArray(values)) {
    throw new TypeError("Embedding vector must be an array of finite numbers");
  }
  if (values.length === 0) {
    throw new RangeError("Embedding vector must not be empty");
  }
  if (!Number.isInteger(expectedDim) || expectedDim <= 0) {
    throw new RangeError(`Expected embedding dimension must be a positive integer, got ${expectedDim}`);
  }
  if (values.length !== expectedDim) {
    throw new RangeError(
      `Embedding dimension mismatch: expected ${expectedDim}, got ${values.length}`
    );
  }

  const formatted: string[] = new Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    const val = values[i];
    if (typeof val !== "number" || !Number.isFinite(val)) {
      throw new RangeError(`Embedding value at index ${i} must be a finite number`);
    }
    formatted[i] = String(val);
  }

  return `[${formatted.join(",")}]`;
}

function assertNonEmptyString(value: string, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new RangeError(`${label} must be a non-empty string`);
  }
  return value.trim();
}

/**
 * Upserts meeting chunk embeddings using parameterized $executeRaw queries with ::vector cast.
 * Conflicts on (meetingId, chunkIndex) update content, speaker, timestamps, metadata, embedding, and model.
 */
export async function upsertMeetingEmbeddings(
  db: EmbeddingDbClient,
  meetingId: string,
  chunks: MeetingEmbeddingInput[],
  model: string = DEFAULT_EMBEDDING_MODEL
): Promise<number> {
  const validMeetingId = assertNonEmptyString(meetingId, "meetingId");
  const validModel = assertNonEmptyString(model, "model");

  if (!Array.isArray(chunks)) {
    throw new TypeError("chunks must be an array");
  }
  if (chunks.length === 0) {
    return 0;
  }

  let affected = 0;
  for (const chunk of chunks) {
    if (!Number.isInteger(chunk.chunkIndex) || chunk.chunkIndex < 0) {
      throw new RangeError(
        `chunkIndex must be a non-negative integer, got ${chunk.chunkIndex}`
      );
    }
    assertNonEmptyString(chunk.content, `chunk[${chunk.chunkIndex}].content`);

    const startTimeMs = chunk.startTimeMs ?? 0;
    const endTimeMs = chunk.endTimeMs ?? 0;
    if (!Number.isFinite(startTimeMs) || startTimeMs < 0) {
      throw new RangeError(
        `chunk[${chunk.chunkIndex}].startTimeMs must be a non-negative finite number`
      );
    }
    if (!Number.isFinite(endTimeMs) || endTimeMs < 0) {
      throw new RangeError(
        `chunk[${chunk.chunkIndex}].endTimeMs must be a non-negative finite number`
      );
    }

    const vectorLiteral = formatVectorLiteral(chunk.embedding, EMBEDDING_DIMENSIONS);
    const id = chunk.id ? assertNonEmptyString(chunk.id, `chunk[${chunk.chunkIndex}].id`) : randomUUID();
    const speaker = chunk.speaker ?? null;
    const metadataJson =
      chunk.metadata === undefined || chunk.metadata === null
        ? null
        : JSON.stringify(chunk.metadata);

    const count = await db.$executeRaw`
      INSERT INTO "MeetingEmbedding" (
        "id",
        "meetingId",
        "chunkIndex",
        "content",
        "speaker",
        "startTimeMs",
        "endTimeMs",
        "metadata",
        "embedding",
        "model"
      )
      VALUES (
        ${id},
        ${validMeetingId},
        ${chunk.chunkIndex},
        ${chunk.content},
        ${speaker},
        ${startTimeMs},
        ${endTimeMs},
        ${metadataJson}::jsonb,
        ${vectorLiteral}::vector,
        ${validModel}
      )
      ON CONFLICT ("meetingId", "chunkIndex")
      DO UPDATE SET
        "content" = EXCLUDED."content",
        "speaker" = EXCLUDED."speaker",
        "startTimeMs" = EXCLUDED."startTimeMs",
        "endTimeMs" = EXCLUDED."endTimeMs",
        "metadata" = EXCLUDED."metadata",
        "embedding" = EXCLUDED."embedding",
        "model" = EXCLUDED."model"
    `;

    affected += count;
  }

  return affected;
}

/**
 * Searches meeting chunk embeddings by cosine similarity (1 - ("embedding" <=> $1::vector)).
 * Returns matching chunks ordered from highest similarity score to lowest.
 */
export async function searchSimilarMeetingChunks(
  db: EmbeddingDbClient,
  meetingId: string,
  queryEmbedding: number[],
  options: SearchSimilarMeetingChunksOptions = {}
): Promise<SimilarMeetingChunk[]> {
  const validMeetingId = assertNonEmptyString(meetingId, "meetingId");
  const vectorLiteral = formatVectorLiteral(queryEmbedding, EMBEDDING_DIMENSIONS);

  const rawLimit = options.limit ?? DEFAULT_SEARCH_LIMIT;
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > MAX_SEARCH_LIMIT) {
    throw new RangeError(
      `limit must be an integer between 1 and ${MAX_SEARCH_LIMIT}, got ${rawLimit}`
    );
  }

  const minScore = options.minScore ?? null;
  if (minScore !== null && (typeof minScore !== "number" || !Number.isFinite(minScore) || minScore < -1 || minScore > 1)) {
    throw new RangeError(
      `minScore must be a finite number between -1 and 1, got ${minScore}`
    );
  }

  const rows = await db.$queryRaw<SimilarMeetingChunk[]>`
    SELECT
      "id",
      "meetingId",
      "chunkIndex",
      "content",
      "speaker",
      "startTimeMs",
      "endTimeMs",
      "metadata",
      "model",
      "createdAt",
      1 - ("embedding" <=> ${vectorLiteral}::vector) AS "score"
    FROM "MeetingEmbedding"
    WHERE "meetingId" = ${validMeetingId}
      AND (
        ${minScore}::double precision IS NULL
        OR 1 - ("embedding" <=> ${vectorLiteral}::vector) >= ${minScore}
      )
    ORDER BY "embedding" <=> ${vectorLiteral}::vector ASC
    LIMIT ${rawLimit}
  `;

  return rows.map((row) => ({
    ...row,
    score: Number(row.score),
  }));
}
