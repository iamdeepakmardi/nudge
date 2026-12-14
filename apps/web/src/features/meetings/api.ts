import { api } from "@/lib/api/client";
import type { DashboardMeeting, SearchMatch } from "@/features/dashboard/types";
import type {
  ActionItem,
  CarriedOverActionItem,
  MeetingDetail,
  MeetingSeries,
  SeriesOccurrence,
  WorkspaceRole,
} from "./types";
import type { TranscriptSegment } from "@motivecho/types";

export interface ListMeetingsParams {
  q?: string;
  status?: string;
  workspaceId?: string;
  page?: number;
  limit?: number;
}

export interface ListMeetingsResponse {
  meetings: DashboardMeeting[];
  pagination?: { totalPages?: number; page?: number; total?: number };
}

export const meetingsApi = {
  list: (params: ListMeetingsParams) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set("q", params.q);
    if (params.status && params.status !== "all") sp.set("status", params.status);
    if (params.workspaceId && params.workspaceId !== "all") sp.set("workspaceId", params.workspaceId);
    sp.set("page", String(params.page ?? 1));
    sp.set("limit", String(params.limit ?? 12));
    return api.get<ListMeetingsResponse>(`/api/meetings?${sp.toString()}`);
  },

  search: (params: Omit<ListMeetingsParams, "page" | "limit">) => {
    const sp = new URLSearchParams({ q: (params.q ?? "").trim() });
    if (params.status && params.status !== "all") sp.set("status", params.status);
    if (params.workspaceId && params.workspaceId !== "all") sp.set("workspaceId", params.workspaceId);
    return api.get<{ meetings: SearchMatch[] }>(`/api/meetings/search?${sp.toString()}`);
  },

  create: (payload: { title: string; meetingUrl?: string; workspaceId?: string }) =>
    api.post<{ meeting: DashboardMeeting }>("/api/meetings", payload),

  update: (meetingId: string, payload: { title: string }) =>
    api.patch<{ meeting: DashboardMeeting }>(`/api/meetings/${meetingId}`, payload),

  delete: (meetingId: string) => api.delete<void>(`/api/meetings/${meetingId}`),

  get: (meetingId: string) =>
    api.get<{
      meeting: MeetingDetail;
      role: WorkspaceRole | null;
      series?: MeetingSeries | null;
      seriesOccurrences?: SeriesOccurrence[];
      carriedOverActionItems?: CarriedOverActionItem[];
    }>(`/api/meetings/${meetingId}`),

  getTranscript: (meetingId: string) =>
    api.get<{ segments: TranscriptSegment[] }>(`/api/meetings/${meetingId}/transcript`),

  getRecordingBlob: (meetingId: string) => api.blob(`/api/meetings/${meetingId}/recording`),

  uploadRecording: (
    meetingId: string,
    payload: { audioBase64: string; contentType: string; ext: string }
  ) => api.post<void>(`/api/meetings/${meetingId}/recording`, payload),

  analyze: (meetingId: string, templateKey?: string) =>
    api.post<void>(`/api/meetings/${meetingId}/analyze`, templateKey ? { templateKey } : {}),

  translate: (meetingId: string, targetLanguage: string) =>
    api.post<{
      target_language: string;
      summary: string[];
      decisions: string[];
      action_items: Array<{ owner: string; task: string; deadline: string }>;
      segments: Array<{ id?: string; speaker: string; text: string; startTimeMs: number }>;
    }>(`/api/meetings/${meetingId}/translate`, { targetLanguage }),

  transcribeUpload: (
    meetingId: string,
    payload: { mode: "upload"; audioBase64: string; filename: string }
  ) => api.post<void>(`/api/meetings/${meetingId}/transcribe`, payload),

  joinBot: (meetingId: string) => api.post<void>(`/api/meetings/${meetingId}/bot/join`, {}),

  leaveBot: (meetingId: string) => api.post<void>(`/api/meetings/${meetingId}/bot/leave`),

  createActionItem: (
    meetingId: string,
    payload: {
      task: string;
      assigneeId: string | null;
      ownerName: string;
      deadline?: string;
    }
  ) => api.post<{ actionItem: ActionItem }>(`/api/meetings/${meetingId}/action-items`, payload),

  updateActionItem: (
    meetingId: string,
    itemId: string,
    payload: Partial<{
      done: boolean;
      task: string;
      assigneeId: string | null;
      ownerName: string;
      deadline: string | null;
    }>
  ) => api.patch<{ actionItem: ActionItem }>(`/api/meetings/${meetingId}/action-items/${itemId}`, payload),

  deleteActionItem: (meetingId: string, itemId: string) =>
    api.delete<void>(`/api/meetings/${meetingId}/action-items/${itemId}`),

  updateTranscriptSegment: (meetingId: string, segmentId: string, payload: { text: string }) =>
    api.patch<void>(`/api/meetings/${meetingId}/transcript/segments/${segmentId}`, payload),

  renameSpeaker: (meetingId: string, payload: { oldSpeaker: string; newSpeaker: string }) =>
    api.post<void>(`/api/meetings/${meetingId}/transcript/speakers/rename`, payload),

  exportTranscriptBlob: (meetingId: string, format: "txt" | "json" | "srt" | "vtt") =>
    api.blob(`/api/meetings/${meetingId}/transcript/export?format=${format}`),

  askQuestion: (meetingId: string, question: string) =>
    api.post<{
      answer: string;
      citations: Array<{ speaker: string; text: string; startTimeMs: number }>;
    }>(`/api/meetings/${meetingId}/qa`, { question }),
};

export const seriesApi = {
  create: (payload: {
    meetingId?: string;
    workspaceId?: string;
    title?: string;
    meetingUrl?: string;
    daysOfWeek: number[];
    timeOfDay: string;
    timezone: string;
    autoJoin?: boolean;
  }) => api.post<{ series: MeetingSeries; linkedMeetingIds: string[] }>("/api/series", payload),

  update: (
    seriesId: string,
    payload: Partial<{
      title: string;
      meetingUrl: string;
      daysOfWeek: number[];
      timeOfDay: string;
      timezone: string;
      autoJoin: boolean;
      active: boolean;
    }>
  ) => api.patch<{ series: MeetingSeries }>(`/api/series/${seriesId}`, payload),

  delete: (seriesId: string) =>
    api.delete<{ deleted: boolean; id: string }>(`/api/series/${seriesId}`),

  createOccurrence: (seriesId: string, payload?: { title?: string }) =>
    api.post<{ meeting: DashboardMeeting }>(`/api/series/${seriesId}/occurrences`, payload ?? {}),
};
