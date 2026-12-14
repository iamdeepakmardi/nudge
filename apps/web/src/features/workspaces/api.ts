import { api } from "@/lib/api/client";
import type {
  WorkspaceActionItem,
  WorkspaceAnalytics,
  WorkspaceInfo,
  WorkspaceQAResponse,
} from "./types";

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

  listActionItems: (
    workspaceId: string,
    params: { status?: "all" | "open" | "done"; q?: string } = {}
  ) => {
    const search = new URLSearchParams();
    if (params.status) search.set("status", params.status);
    if (params.q?.trim()) search.set("q", params.q.trim());
    const qs = search.toString();
    return api.get<{ actionItems: WorkspaceActionItem[] }>(
      `/api/workspaces/${workspaceId}/action-items${qs ? `?${qs}` : ""}`
    );
  },

  getAnalytics: (workspaceId: string) =>
    api.get<{ analytics: WorkspaceAnalytics }>(`/api/workspaces/${workspaceId}/analytics`),

  askQA: (workspaceId: string, question: string) =>
    api.post<WorkspaceQAResponse>(`/api/workspaces/${workspaceId}/qa`, { question }),

  listTrackers: (workspaceId: string) =>
    api.get<{
      trackers: Array<{
        id: string;
        workspaceId: string;
        name: string;
        keywords: string[];
        color: string;
        enabled: boolean;
      }>;
    }>(`/api/workspaces/${workspaceId}/trackers`),

  createTracker: (
    workspaceId: string,
    payload: { name: string; keywords: string[]; color?: string }
  ) =>
    api.post<{ tracker: { id: string; name: string; keywords: string[]; color: string; enabled: boolean } }>(
      `/api/workspaces/${workspaceId}/trackers`,
      payload
    ),

  updateTracker: (
    workspaceId: string,
    trackerId: string,
    payload: { enabled?: boolean; name?: string; keywords?: string[] }
  ) => api.patch<void>(`/api/workspaces/${workspaceId}/trackers/${trackerId}`, payload),

  deleteTracker: (workspaceId: string, trackerId: string) =>
    api.delete<void>(`/api/workspaces/${workspaceId}/trackers/${trackerId}`),

  listTemplates: (workspaceId: string) =>
    api.get<{
      presets: Array<{ id: string; name: string; description: string; prompt: string; isPreset: true }>;
      templates: Array<{ id: string; name: string; description?: string | null; prompt: string }>;
    }>(`/api/workspaces/${workspaceId}/templates`),

  createTemplate: (
    workspaceId: string,
    payload: { name: string; description?: string; prompt: string }
  ) =>
    api.post<{ template: { id: string; name: string; description?: string | null; prompt: string } }>(
      `/api/workspaces/${workspaceId}/templates`,
      payload
    ),

  deleteTemplate: (workspaceId: string, templateId: string) =>
    api.delete<void>(`/api/workspaces/${workspaceId}/templates/${templateId}`),
};
