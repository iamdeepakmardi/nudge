import type { ListMeetingsParams } from "@/features/meetings/api";

export const queryKeys = {
  auth: {
    me: ["auth", "me"] as const,
  },
  workspaces: {
    all: ["workspaces"] as const,
    actionItems: (workspaceId: string, status: string, q: string) =>
      ["workspaces", workspaceId, "action-items", status, q] as const,
    analytics: (workspaceId: string) =>
      ["workspaces", workspaceId, "analytics"] as const,
  },
  meetings: {
    all: ["meetings"] as const,
    list: (params: ListMeetingsParams) => ["meetings", "list", params] as const,
    search: (params: Omit<ListMeetingsParams, "page" | "limit">) =>
      ["meetings", "search", params] as const,
    detail: (id: string) => ["meetings", "detail", id] as const,
    transcript: (id: string) => ["meetings", "transcript", id] as const,
  },
  calendar: {
    events: ["calendar", "events"] as const,
    status: ["calendar", "status"] as const,
  },
  integrations: {
    list: (workspaceId?: string | null) =>
      ["integrations", workspaceId ?? "default"] as const,
  },
  billing: {
    plan: ["billing", "plan"] as const,
    invoices: ["billing", "invoices"] as const,
    usage: ["billing", "usage"] as const,
  },
};
