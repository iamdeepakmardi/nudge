import type { Meeting, TranscriptSegment } from "@clarity/types";

export interface ActionItem {
  id: string;
  owner: string;
  task: string;
  deadline: string;
  done: boolean;
}

export interface MeetingDetail extends Meeting {
  summary: string[];
  decisions: string[];
  actionItems: ActionItem[];
  speakers: { name: string; percentage: number }[];
  transcript: TranscriptSegment[];
}

export const MOCK_MEETINGS: MeetingDetail[] = [
  {
    id: "11111111-1111-1111-1111-111111111111",
    workspaceId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    title: "Q4 Architecture & Microservices Sync",
    meetingUrl: "https://meet.google.com/abc-defg-hij",
    status: "completed",
    startedAt: "2026-11-28T09:00:00.000Z",
    endedAt: "2026-11-28T09:45:00.000Z",
    summary: [
      "Agreed to use NATS for real-time event streaming between transcription and AI services.",
      "Confirmed PostgreSQL (Neon) with GIN indexes for full-text meeting search.",
      "Targeted <500ms end-to-end latency for live transcript chunks.",
    ],
    decisions: [
      "Use Go for the Stripe billing service to guarantee idempotent webhook handling.",
      "Deploy Python AI and transcription workers on AWS EC2 behind Nginx.",
    ],
    actionItems: [
      {
        id: "ai-1",
        owner: "Deepak",
        task: "Scaffold Next.js dashboard and meeting detail pages",
        deadline: "Nov 30",
        done: true,
      },
      {
        id: "ai-2",
        owner: "Alex",
        task: "Set up Deepgram WebSocket client in transcription-service",
        deadline: "Dec 2",
        done: false,
      },
    ],
    speakers: [
      { name: "Deepak", percentage: 58 },
      { name: "Alex", percentage: 42 },
    ],
    transcript: [
      {
        id: "t-1",
        meetingId: "11111111-1111-1111-1111-111111111111",
        speaker: "Deepak",
        text: "Let's finalize the event bus between transcription and the AI pipeline.",
        startTimeMs: 1200,
        endTimeMs: 4800,
        confidence: 0.98,
        isFinal: true,
      },
      {
        id: "t-2",
        meetingId: "11111111-1111-1111-1111-111111111111",
        speaker: "Alex",
        text: "NATS gives us sub-millisecond pub/sub and queue groups out of the box.",
        startTimeMs: 5100,
        endTimeMs: 9200,
        confidence: 0.97,
        isFinal: true,
      },
    ],
  },
  {
    id: "22222222-2222-2222-2222-222222222222",
    workspaceId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    title: "Customer Onboarding — Acme Corp",
    meetingUrl: "https://zoom.us/j/987654321",
    status: "processing",
    startedAt: "2026-11-28T11:00:00.000Z",
    summary: ["AI summary is currently being generated..."],
    decisions: [],
    actionItems: [],
    speakers: [{ name: "Deepak", percentage: 100 }],
    transcript: [],
  },
  {
    id: "33333333-3333-3333-3333-333333333333",
    workspaceId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    title: "Weekly Product & Design Review",
    meetingUrl: "https://meet.google.com/xyz-uvwx-rst",
    status: "scheduled",
    startedAt: "2026-11-29T15:00:00.000Z",
    summary: [],
    decisions: [],
    actionItems: [],
    speakers: [],
    transcript: [],
  },
];
