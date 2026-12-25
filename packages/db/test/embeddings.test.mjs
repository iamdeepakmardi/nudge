import test from "node:test";
import assert from "node:assert/strict";

const {
  EMBEDDING_DIMENSIONS,
  DEFAULT_EMBEDDING_MODEL,
  formatVectorLiteral,
  upsertMeetingEmbeddings,
  searchSimilarMeetingChunks,
} = await import("../src/embeddings.js");

const indexExports = await import("../src/index.js");

function makeVector(dim = EMBEDDING_DIMENSIONS, fill = 0.01) {
  return Array.from({ length: dim }, (_, i) => (i === 0 ? fill : 0));
}

test("index.js re-exports embedding helpers and constants", () => {
  assert.equal(indexExports.EMBEDDING_DIMENSIONS, 1536);
  assert.equal(indexExports.DEFAULT_EMBEDDING_MODEL, "text-embedding-3-small");
  assert.equal(typeof indexExports.formatVectorLiteral, "function");
  assert.equal(typeof indexExports.upsertMeetingEmbeddings, "function");
  assert.equal(typeof indexExports.searchSimilarMeetingChunks, "function");
});

test("formatVectorLiteral formats valid vectors and validates dimensions/values", () => {
  const vec = makeVector(EMBEDDING_DIMENSIONS, 0.5);
  const literal = formatVectorLiteral(vec);
  assert.ok(literal.startsWith("[0.5,0,"));
  assert.ok(literal.endsWith("]"));
  assert.equal(literal.slice(1, -1).split(",").length, EMBEDDING_DIMENSIONS);

  assert.equal(formatVectorLiteral([0.1, -0.2, 0.3], 3), "[0.1,-0.2,0.3]");

  assert.throws(() => formatVectorLiteral("not-an-array"), /array/i);
  assert.throws(() => formatVectorLiteral([]), /empty/i);
  assert.throws(() => formatVectorLiteral([0.1, 0.2], 3), /dimension mismatch/i);
  assert.throws(() => formatVectorLiteral([0.1, Number.NaN], 2), /finite number/i);
  assert.throws(() => formatVectorLiteral([0.1, Number.POSITIVE_INFINITY], 2), /finite number/i);
  assert.throws(() => formatVectorLiteral([0.1, "0.2"], 2), /finite number/i);
  assert.throws(() => formatVectorLiteral([0.1], 0), /positive integer/i);
});

test("upsertMeetingEmbeddings returns 0 for empty chunks without hitting DB", async () => {
  let called = false;
  const mockDb = {
    async $executeRaw() {
      called = true;
      return 1;
    },
    async $queryRaw() {
      return [];
    },
  };

  const count = await upsertMeetingEmbeddings(mockDb, "meeting-1", []);
  assert.equal(count, 0);
  assert.equal(called, false);
});

test("upsertMeetingEmbeddings executes parameterized upsert with vector and jsonb casts", async () => {
  const calls = [];
  const mockDb = {
    async $executeRaw(strings, ...values) {
      calls.push({ sql: strings.join("?"), values });
      return 1;
    },
    async $queryRaw() {
      return [];
    },
  };

  const vec = makeVector(EMBEDDING_DIMENSIONS, 0.25);
  const affected = await upsertMeetingEmbeddings(
    mockDb,
    "meeting-42",
    [
      {
        id: "emb-1",
        chunkIndex: 0,
        content: "Alice agreed to ship the API on Friday.",
        speaker: "Alice",
        startTimeMs: 1000,
        endTimeMs: 5500,
        metadata: { segmentIds: ["seg-1"] },
        embedding: vec,
      },
      {
        chunkIndex: 1,
        content: "Bob will follow up with QA.",
        embedding: vec,
      },
    ]
  );

  assert.equal(affected, 2);
  assert.equal(calls.length, 2);

  const first = calls[0];
  assert.match(first.sql, /INSERT INTO "MeetingEmbedding"/);
  assert.match(first.sql, /::vector/);
  assert.match(first.sql, /::jsonb/);
  assert.match(first.sql, /ON CONFLICT \("meetingId", "chunkIndex"\)/);
  assert.equal(first.values[0], "emb-1");
  assert.equal(first.values[1], "meeting-42");
  assert.equal(first.values[2], 0);
  assert.equal(first.values[3], "Alice agreed to ship the API on Friday.");
  assert.equal(first.values[4], "Alice");
  assert.equal(first.values[5], 1000);
  assert.equal(first.values[6], 5500);
  assert.equal(first.values[7], JSON.stringify({ segmentIds: ["seg-1"] }));
  assert.equal(first.values[8], formatVectorLiteral(vec));
  assert.equal(first.values[9], DEFAULT_EMBEDDING_MODEL);

  const second = calls[1];
  assert.equal(typeof second.values[0], "string");
  assert.ok(second.values[0].length > 0);
  assert.equal(second.values[4], null);
  assert.equal(second.values[5], 0);
  assert.equal(second.values[6], 0);
  assert.equal(second.values[7], null);
});

test("upsertMeetingEmbeddings rejects invalid inputs", async () => {
  const mockDb = {
    async $executeRaw() {
      return 1;
    },
    async $queryRaw() {
      return [];
    },
  };
  const vec = makeVector();

  await assert.rejects(
    () => upsertMeetingEmbeddings(mockDb, "   ", [{ chunkIndex: 0, content: "hi", embedding: vec }]),
    /meetingId/i
  );
  await assert.rejects(
    () => upsertMeetingEmbeddings(mockDb, "m-1", [{ chunkIndex: -1, content: "hi", embedding: vec }]),
    /chunkIndex/i
  );
  await assert.rejects(
    () => upsertMeetingEmbeddings(mockDb, "m-1", [{ chunkIndex: 0, content: "  ", embedding: vec }]),
    /content/i
  );
  await assert.rejects(
    () => upsertMeetingEmbeddings(mockDb, "m-1", [{ chunkIndex: 0, content: "hi", embedding: [0.1] }]),
    /dimension mismatch/i
  );
  await assert.rejects(
    () => upsertMeetingEmbeddings(mockDb, "m-1", [{ chunkIndex: 0, content: "hi", embedding: vec }], ""),
    /model/i
  );
});

test("searchSimilarMeetingChunks runs parameterized cosine similarity query", async () => {
  const calls = [];
  const createdAt = new Date("2026-12-25T10:00:00.000Z");
  const mockDb = {
    async $executeRaw() {
      return 0;
    },
    async $queryRaw(strings, ...values) {
      calls.push({ sql: strings.join("?"), values });
      return [
        {
          id: "emb-1",
          meetingId: "meeting-42",
          chunkIndex: 0,
          content: "Launch date is Friday.",
          speaker: "Alice",
          startTimeMs: 1000,
          endTimeMs: 4000,
          metadata: null,
          model: DEFAULT_EMBEDDING_MODEL,
          createdAt,
          score: "0.9125",
        },
      ];
    },
  };

  const queryVec = makeVector(EMBEDDING_DIMENSIONS, 0.75);
  const results = await searchSimilarMeetingChunks(mockDb, "meeting-42", queryVec, {
    limit: 5,
    minScore: 0.7,
  });

  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.match(call.sql, /1 - \("embedding" <=> \?::vector\) AS "score"/);
  assert.match(call.sql, /ORDER BY "embedding" <=> \?::vector ASC/);
  assert.match(call.sql, /LIMIT \?/);
  assert.equal(call.values[0], formatVectorLiteral(queryVec));
  assert.equal(call.values[1], "meeting-42");
  assert.equal(call.values[2], 0.7);
  assert.equal(call.values[3], formatVectorLiteral(queryVec));
  assert.equal(call.values[4], 0.7);
  assert.equal(call.values[5], formatVectorLiteral(queryVec));
  assert.equal(call.values[6], 5);

  assert.equal(results.length, 1);
  assert.equal(results[0].score, 0.9125);
  assert.equal(typeof results[0].score, "number");
  assert.equal(results[0].createdAt, createdAt);
});

test("searchSimilarMeetingChunks validates limit, minScore, meetingId, and embedding", async () => {
  const mockDb = {
    async $executeRaw() {
      return 0;
    },
    async $queryRaw() {
      return [];
    },
  };
  const queryVec = makeVector();

  await assert.rejects(
    () => searchSimilarMeetingChunks(mockDb, "", queryVec),
    /meetingId/i
  );
  await assert.rejects(
    () => searchSimilarMeetingChunks(mockDb, "m-1", [1, 2, 3]),
    /dimension mismatch/i
  );
  await assert.rejects(
    () => searchSimilarMeetingChunks(mockDb, "m-1", queryVec, { limit: 0 }),
    /limit/i
  );
  await assert.rejects(
    () => searchSimilarMeetingChunks(mockDb, "m-1", queryVec, { limit: 101 }),
    /limit/i
  );
  await assert.rejects(
    () => searchSimilarMeetingChunks(mockDb, "m-1", queryVec, { minScore: 1.5 }),
    /minScore/i
  );
  await assert.rejects(
    () => searchSimilarMeetingChunks(mockDb, "m-1", queryVec, { minScore: -1.5 }),
    /minScore/i
  );
});
