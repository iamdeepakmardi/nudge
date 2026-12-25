-- Enable pgvector extension for meeting chunk semantic embeddings
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateTable
CREATE TABLE IF NOT EXISTS "MeetingEmbedding" (
    "id" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "speaker" TEXT,
    "startTimeMs" INTEGER NOT NULL DEFAULT 0,
    "endTimeMs" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "embedding" vector(1536) NOT NULL,
    "model" TEXT NOT NULL DEFAULT 'text-embedding-3-small',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeetingEmbedding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "MeetingEmbedding_meetingId_chunkIndex_key"
  ON "MeetingEmbedding"("meetingId", "chunkIndex");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MeetingEmbedding_meetingId_idx"
  ON "MeetingEmbedding"("meetingId");

-- HNSW index for fast approximate cosine similarity search (requires pgvector >= 0.5).
-- For pgvector < 0.5, use IVFFlat instead:
-- CREATE INDEX IF NOT EXISTS "MeetingEmbedding_embedding_ivfflat_idx"
--   ON "MeetingEmbedding"
--   USING ivfflat ("embedding" vector_cosine_ops)
--   WITH (lists = 100);
CREATE INDEX IF NOT EXISTS "MeetingEmbedding_embedding_hnsw_idx"
  ON "MeetingEmbedding"
  USING hnsw ("embedding" vector_cosine_ops);

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'MeetingEmbedding_meetingId_fkey'
  ) THEN
    ALTER TABLE "MeetingEmbedding"
      ADD CONSTRAINT "MeetingEmbedding_meetingId_fkey"
      FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
