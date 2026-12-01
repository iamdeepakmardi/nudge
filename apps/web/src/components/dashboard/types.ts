import type { WorkspaceRole } from "@/components/workspace-context";
import type { Meeting } from "@nudge/types";

export const STATUSES = [
  "all",
  "completed",
  "recording",
  "processing",
  "scheduled",
  "failed",
] as const;

export type DashboardMeeting = Meeting & { userRole?: WorkspaceRole };

export interface CalendarEvent {
  id: string;
  summary?: string;
  meetingUrl?: string | null;
  start?: { dateTime?: string; date?: string };
}

export interface SearchMatch {
  id: string;
  title: string;
  meetingUrl: string;
  status: string;
  createdAt: string;
  sentimentLabel?: string | null;
  matchedSnippet?: string | null;
}
