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
