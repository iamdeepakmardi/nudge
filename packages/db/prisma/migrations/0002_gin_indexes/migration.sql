-- GIN full-text search indexes for Meetings and TranscriptSegments
CREATE INDEX IF NOT EXISTS "Meeting_fts_gin_idx"
  ON "Meeting"
  USING GIN (to_tsvector('english', coalesce("title", '') || ' ' || coalesce("aiSummary", '')));

CREATE INDEX IF NOT EXISTS "TranscriptSegment_text_gin_idx"
  ON "TranscriptSegment"
  USING GIN (to_tsvector('english', coalesce("text", '')));
