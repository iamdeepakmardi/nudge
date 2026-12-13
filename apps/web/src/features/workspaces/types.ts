export type WorkspaceRole = "owner" | "admin" | "member" | "viewer";

export interface WorkspaceMemberInfo {
  id: string;
  role: WorkspaceRole;
  user: { id: string; name: string; email: string };
}

export interface WorkspaceInviteInfo {
  id: string;
  email: string;
  role: WorkspaceRole;
  expiresAt: string;
  createdAt: string;
}

export interface WorkspaceInfo {
  id: string;
  name: string;
  ownerId: string;
  autoJoinRule?: "all" | "external_only" | "manual";
  botName?: string | null;
  botConsentMessage?: string | null;
  owner: { id: string; name: string; email: string };
  members: WorkspaceMemberInfo[];
  invites?: WorkspaceInviteInfo[];
  currentUserRole?: WorkspaceRole;
}

export interface WorkspacePerson {
  id: string;
  name: string;
  email: string;
}

export interface WorkspaceActionItem {
  id: string;
  meetingId: string;
  task: string;
  ownerName: string;
  deadline: string | null;
  done: boolean;
  createdAt: string;
  meeting: {
    id: string;
    title: string;
    createdAt: string;
  };
  assignee?: {
    id: string;
    name: string;
    email: string;
  } | null;
}

export interface WorkspaceAnalytics {
  totalMeetings: number;
  completedMeetings: number;
  totalDurationSec: number;
  totalActionItems: number;
  completedActionItems: number;
  openActionItems: number;
  completionRate: number;
  meetingsLast7Days: number;
  meetingsByStatus: Record<string, number>;
  topSpeakers: Array<{
    speaker: string;
    segmentCount: number;
    talkTimeMs: number;
  }>;
}

export interface WorkspaceQACitation {
  speaker: string;
  text: string;
  startTimeMs: number;
  meetingId?: string | null;
  meetingTitle?: string | null;
}

export interface WorkspaceQAResponse {
  answer: string;
  citations: WorkspaceQACitation[];
}
