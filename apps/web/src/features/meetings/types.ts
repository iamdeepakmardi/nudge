import type { SmartChapter, TopicMatch } from "@motivecho/types";

export interface ActionItem {
  id: string;
  assigneeId?: string | null;
  assignee?: { id: string; name: string; email: string } | null;
  ownerName: string;
  task: string;
  deadline: string | null;
  done: boolean;
}

export interface MeetingSeries {
  id: string;
  title: string;
  meetingUrl: string;
  daysOfWeek: number[];
  timeOfDay: string;
  timezone: string;
  autoJoin: boolean;
  active: boolean;
  lastTriggeredAt?: string | null;
}

export interface SeriesOccurrence {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  startedAt?: string | null;
  occurrenceDate?: string | null;
}

export interface CarriedOverActionItem extends ActionItem {
  meetingId: string;
  createdAt?: string;
  meeting: {
    id: string;
    title: string;
    createdAt: string;
    startedAt?: string | null;
    occurrenceDate?: string | null;
  };
}

export interface MeetingDetail {
  id: string;
  workspaceId: string;
  seriesId?: string | null;
  occurrenceDate?: string | null;
  title: string;
  meetingUrl: string;
  status: string;
  aiSummary: string | null;
  decisions?: string[];
  sentimentScore?: number | null;
  sentimentLabel?: string | null;
  templateKey?: string | null;
  chapters?: SmartChapter[] | null;
  topicMatches?: TopicMatch[] | null;
  recordingUrl?: string | null;
  botId?: string | null;
  botStatus?: string | null;
  startedAt?: string | null;
  participants: { id: string; name: string; talkPct: number }[];
  actionItems: ActionItem[];
}

import type { WorkspacePerson, WorkspaceRole } from "@/features/workspaces/types";

export type { WorkspacePerson, WorkspaceRole };

export function formatTimeMs(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
