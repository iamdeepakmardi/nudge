import crypto from "node:crypto";
import { prisma } from "@motivecho/db";
import { env } from "../../core/env.js";

const SEED_MEETINGS = [
  {
    title: "Q3 Product Roadmap & Onboarding Sync",
    meetingUrl: "https://meet.google.com/abc-defg-hij",
    aiSummary:
      "• Activation rate climbed from 38% to 46% after launching the interactive onboarding checklist.\n• Enterprise workspace SSO setup remains the primary drop-off point.\n• Team aligned on shipping simplified SAML metadata import by Friday.",
    participants: [
      { name: "Alex Rivera", email: "alex@motivecho.ai", talkPct: 42 },
      { name: "Maya Chen", email: "maya@motivecho.ai", talkPct: 35 },
      { name: "Jordan Patel", email: "jordan@motivecho.ai", talkPct: 23 },
    ],
    actionItems: [
      { ownerName: "Alex Rivera", task: "Simplify SAML metadata import flow", deadline: "Friday", done: false },
      { ownerName: "Maya Chen", task: "Add API gateway validation for SSO configs", deadline: "Thursday", done: true },
      { ownerName: "Jordan Patel", task: "Publish customer rollout guide in Notion", deadline: "Next Monday", done: false },
    ],
    segments: [
      { speaker: "Alex Rivera", text: "Thanks everyone for joining the Q3 product sync. Let's review the onboarding funnel metrics first.", startTimeMs: 0, endTimeMs: 5200 },
      { speaker: "Maya Chen", text: "Activation rate climbed from 38% to 46% after we shipped the interactive checklist on Tuesday.", startTimeMs: 5400, endTimeMs: 11200 },
      { speaker: "Jordan Patel", text: "One blocker we noticed is SSO setup taking too long for enterprise workspaces.", startTimeMs: 11500, endTimeMs: 17300 },
      { speaker: "Alex Rivera", text: "Agreed. I'll simplify the SAML metadata flow by Friday.", startTimeMs: 17600, endTimeMs: 22400 },
    ],
  },
  {
    title: "Enterprise SSO Architecture Review",
    meetingUrl: "https://zoom.us/j/9876543210",
    aiSummary:
      "• Reviewed JWT rotation and workspace-scoped RBAC enforcement across API Gateway and Streaming Gateway.\n• Decided to store OAuth tokens encrypted at rest in Postgres.",
    participants: [
      { name: "Maya Chen", email: "maya@motivecho.ai", talkPct: 55 },
      { name: "Alex Rivera", email: "alex@motivecho.ai", talkPct: 45 },
    ],
    actionItems: [
      { ownerName: "Maya Chen", task: "Document RBAC middleware invariants", deadline: "Wednesday", done: true },
      { ownerName: "Alex Rivera", task: "Add integration test for cross-workspace isolation", deadline: "Friday", done: false },
    ],
    segments: [
      { speaker: "Maya Chen", text: "Let's walk through the JWT verification path between the API gateway and WebSocket rooms.", startTimeMs: 0, endTimeMs: 6100 },
      { speaker: "Alex Rivera", text: "Every query already scopes by workspace ownerId, and we should add an integration test for it.", startTimeMs: 6300, endTimeMs: 12800 },
    ],
  },
  {
    title: "Customer Feedback Triage — Acme Corp",
    meetingUrl: "https://meet.google.com/xyz-uvwx-rst",
    aiSummary:
      "• Acme Corp requested Slack digest formatting improvements and one-click action item completion.\n• Confirmed Dodo Billing Pro plan upgrade for 15 seats.",
    participants: [
      { name: "Jordan Patel", email: "jordan@motivecho.ai", talkPct: 60 },
      { name: "Samira Khan", email: "samira@acme.com", talkPct: 40 },
    ],
    actionItems: [
      { ownerName: "Jordan Patel", task: "Send updated Slack digest template to Acme Corp", deadline: "Tomorrow", done: false },
    ],
    segments: [
      { speaker: "Samira Khan", text: "Our team loves the automatic summaries, and we'd like to check off action items right in the meeting view.", startTimeMs: 0, endTimeMs: 6500 },
      { speaker: "Jordan Patel", text: "We're shipping interactive action items and Slack digest formatting this week.", startTimeMs: 6700, endTimeMs: 12000 },
    ],
  },
];

export async function seedWorkspaceDemoMeetings(workspaceId: string): Promise<void> {
  const now = Date.now();
  for (const [i, m] of SEED_MEETINGS.entries()) {
    const startedAt = new Date(now - (i + 1) * 86_400_000);
    const endedAt = new Date(startedAt.getTime() + 1_800_000);

    const created = await prisma.meeting.create({
      data: {
        workspaceId,
        title: m.title,
        meetingUrl: m.meetingUrl,
        status: "completed",
        aiSummary: m.aiSummary,
        startedAt,
        endedAt,
        participants: {
          create: m.participants,
        },
        actionItems: {
          create: m.actionItems,
        },
      },
    });

    // Best-effort seed transcript segments into transcription-service / MongoDB
    const segments = m.segments.map((s) => ({
      id: crypto.randomUUID(),
      meetingId: created.id,
      speaker: s.speaker,
      text: s.text,
      startTimeMs: s.startTimeMs,
      endTimeMs: s.endTimeMs,
      confidence: 0.98,
      isFinal: true,
    }));

    // Persist segments directly to Postgres so transcript, Q&A, speaker stats,
    // and full-text search work even if transcription-service/Mongo is unavailable.
    await prisma.transcriptSegment
      .createMany({
        data: segments.map((s) => ({
          id: s.id,
          meetingId: created.id,
          speaker: s.speaker,
          text: s.text,
          startTimeMs: s.startTimeMs,
          endTimeMs: s.endTimeMs,
          confidence: s.confidence,
          isFinal: s.isFinal,
        })),
        skipDuplicates: true,
      })
      .catch(() => {});

    fetch(`${env.TRANSCRIPTION_SERVICE_URL}/transcripts/${created.id}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.INTERNAL_SERVICE_SECRET
          ? { "x-service-token": env.INTERNAL_SERVICE_SECRET }
          : {}),
      },
      body: JSON.stringify({ segments }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }
}
