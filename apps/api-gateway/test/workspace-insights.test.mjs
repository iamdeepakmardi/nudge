import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@motivecho/db";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-must-be-at-least-32-chars!!";
process.env.AI_SERVICE_URL = "http://ai-service.test";

const {
  listWorkspaceActionItems,
  getWorkspaceAnalytics,
  askWorkspaceQuestion,
} = await import("../dist/modules/workspaces/workspace-insights.service.js");

test("listWorkspaceActionItems rejects unauthorized workspace access with 404", async () => {
  const origWsFindFirst = prisma.workspace.findFirst;
  prisma.workspace.findFirst = async () => null;
  try {
    await assert.rejects(
      () => listWorkspaceActionItems("user-1", "ws-missing", { status: "open" }),
      (err) => err?.statusCode === 404
    );
  } finally {
    prisma.workspace.findFirst = origWsFindFirst;
  }
});

test("listWorkspaceActionItems returns filtered workspace action items", async () => {
  const origWsFindFirst = prisma.workspace.findFirst;
  const origFindMany = prisma.actionItem.findMany;
  prisma.workspace.findFirst = async () => ({ id: "ws-1", ownerId: "user-1", members: [] });
  let capturedWhere = null;
  prisma.actionItem.findMany = async (args) => {
    capturedWhere = args.where;
    return [
      {
        id: "ai-1",
        meetingId: "m-1",
        task: "Send deck",
        ownerName: "Deepak",
        deadline: "Friday",
        done: false,
        createdAt: new Date(),
        meeting: { id: "m-1", title: "Sync", createdAt: new Date() },
        assignee: null,
      },
    ];
  };

  try {
    const res = await listWorkspaceActionItems("user-1", "ws-1", {
      status: "open",
      q: "deck",
    });
    assert.equal(res.actionItems.length, 1);
    assert.equal(capturedWhere.done, false);
    assert.deepEqual(capturedWhere.meeting, { workspaceId: "ws-1" });
  } finally {
    prisma.workspace.findFirst = origWsFindFirst;
    prisma.actionItem.findMany = origFindMany;
  }
});

test("getWorkspaceAnalytics aggregates meetings, action items, and speaker talk time", async () => {
  const origWsFindFirst = prisma.workspace.findFirst;
  const origMeetingFindMany = prisma.meeting.findMany;
  const origActionItemFindMany = prisma.actionItem.findMany;
  const origQueryRaw = prisma.$queryRaw;

  const now = Date.now();
  let capturedSelect = null;
  prisma.workspace.findFirst = async () => ({ id: "ws-1", ownerId: "user-1", members: [] });
  prisma.meeting.findMany = async (args) => {
    capturedSelect = args?.select ?? null;
    return [
      {
        status: "completed",
        startedAt: new Date(now - 1800_000),
        endedAt: new Date(now),
        createdAt: new Date(now),
      },
      {
        status: "completed",
        startedAt: new Date(now - 20 * 86400_000 - 600_000),
        endedAt: new Date(now - 20 * 86400_000),
        createdAt: new Date(now - 20 * 86400_000),
      },
      {
        status: "scheduled",
        startedAt: null,
        endedAt: null,
        createdAt: new Date(now),
      },
    ];
  };
  prisma.actionItem.findMany = async () => [
    { done: true },
    { done: true },
    { done: false },
    { done: false },
  ];
  prisma.$queryRaw = async () => [
    { speaker: "Deepak", segmentCount: 12n, talkTimeMs: 90000n },
  ];

  try {
    const { analytics } = await getWorkspaceAnalytics("user-1", "ws-1");
    assert.equal(capturedSelect?.durationSec, undefined);
    assert.equal(capturedSelect?.startedAt, true);
    assert.equal(capturedSelect?.endedAt, true);
    assert.equal(analytics.totalMeetings, 3);
    assert.equal(analytics.completedMeetings, 2);
    assert.equal(analytics.totalDurationSec, 2400);
    assert.equal(analytics.totalActionItems, 4);
    assert.equal(analytics.completedActionItems, 2);
    assert.equal(analytics.openActionItems, 2);
    assert.equal(analytics.completionRate, 50);
    assert.equal(analytics.meetingsLast7Days, 2);
    assert.deepEqual(analytics.topSpeakers, [
      { speaker: "Deepak", segmentCount: 12, talkTimeMs: 90000 },
    ]);
  } finally {
    prisma.workspace.findFirst = origWsFindFirst;
    prisma.meeting.findMany = origMeetingFindMany;
    prisma.actionItem.findMany = origActionItemFindMany;
    prisma.$queryRaw = origQueryRaw;
  }
});

test("askWorkspaceQuestion enriches citations with meetingId and meetingTitle", async () => {
  const origWsFindFirst = prisma.workspace.findFirst;
  const origQueryRaw = prisma.$queryRaw;
  const origFetch = globalThis.fetch;

  prisma.workspace.findFirst = async () => ({ id: "ws-1", ownerId: "user-1", members: [] });
  prisma.$queryRaw = async () => [
    {
      id: "seg-1",
      meetingId: "m-42",
      meetingTitle: "Pricing Review",
      speaker: "Deepak",
      text: "We agreed on $29 per seat.",
      startTimeMs: 12000,
    },
  ];
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        answer: "The team agreed on $29 per seat.",
        citations: [
          {
            speaker: "[Pricing Review] Deepak",
            text: "We agreed on $29 per seat.",
            startTimeMs: 12000,
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );

  try {
    const res = await askWorkspaceQuestion("user-1", "ws-1", "What pricing did we agree on?");
    assert.equal(res.answer, "The team agreed on $29 per seat.");
    assert.equal(res.citations[0].meetingId, "m-42");
    assert.equal(res.citations[0].meetingTitle, "Pricing Review");
  } finally {
    prisma.workspace.findFirst = origWsFindFirst;
    prisma.$queryRaw = origQueryRaw;
    globalThis.fetch = origFetch;
  }
});
