import { api } from "./client";
import type { WorkspaceInfo } from "@/components/workspace-context";

export const workspacesApi = {
  list: () => api.get<{ workspaces: WorkspaceInfo[] }>("/api/workspaces"),

  create: (payload: { name: string }) =>
    api.post<{ workspace: WorkspaceInfo }>("/api/workspaces", payload),

  rename: (workspaceId: string, payload: { name: string }) =>
    api.patch<{ workspace: WorkspaceInfo }>(`/api/workspaces/${workspaceId}`, payload),

  updateSettings: (
    workspaceId: string,
    payload: {
      name?: string;
      autoJoinRule?: "all" | "external_only" | "manual";
      botName?: string | null;
      botConsentMessage?: string | null;
    }
  ) => api.patch<{ workspace: WorkspaceInfo }>(`/api/workspaces/${workspaceId}`, payload),

  delete: (workspaceId: string) => api.delete<void>(`/api/workspaces/${workspaceId}`),

  acceptInvite: (token: string) =>
    api.post<void>("/api/workspaces/invites/accept", { token }),

  inviteMember: (payload: {
    email: string;
    role: "admin" | "member" | "viewer";
    workspaceId?: string;
  }) =>
    api.post<{ pending?: boolean; invite?: { email: string } }>("/api/workspaces/members", payload),

  revokeInvite: (inviteId: string) =>
    api.delete<void>(`/api/workspaces/invites/${inviteId}`),

  updateMemberRole: (
    memberId: string,
    role: "admin" | "member" | "viewer",
    workspaceId?: string | null
  ) => {
    const wsQuery = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return api.patch<void>(`/api/workspaces/members/${memberId}${wsQuery}`, { role });
  },

  removeMember: (memberId: string, workspaceId?: string | null) => {
    const wsQuery = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return api.delete<void>(`/api/workspaces/members/${memberId}${wsQuery}`);
  },
};
