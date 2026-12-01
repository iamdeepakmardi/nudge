export interface ActionItem {
  id: string;
  assigneeId?: string | null;
  assignee?: { id: string; name: string; email: string } | null;
  ownerName: string;
  task: string;
  deadline: string | null;
  done: boolean;
}

export interface MeetingDetail {
  id: string;
  workspaceId: string;
  title: string;
  meetingUrl: string;
  status: string;
  aiSummary: string | null;
  decisions?: string[];
  sentimentScore?: number | null;
  sentimentLabel?: string | null;
  recordingUrl?: string | null;
  botId?: string | null;
  botStatus?: string | null;
  participants: { id: string; name: string; talkPct: number }[];
  actionItems: ActionItem[];
}

export type WorkspaceRole = "owner" | "admin" | "member" | "viewer";

export interface WorkspacePerson {
  id: string;
  name: string;
  email: string;
}

export function formatTimeMs(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
