import { api } from "@/lib/api/client";
import type { CalendarEvent } from "@/features/dashboard/types";
import type { IntegrationRecord, InvoiceItem, UsageInfo } from "./types";

export type IntegrationProvider =
  | "slack"
  | "notion"
  | "hubspot"
  | "linear"
  | "jira"
  | "asana"
  | "salesforce"
  | "pipedrive"
  | "webhook";

export type CalendarProvider = "google" | "microsoft";

export interface CalendarStatusResponse {
  connected: boolean;
  providers?: {
    google: { connected: boolean; expiresAt?: string | null };
    microsoft: { connected: boolean; expiresAt?: string | null };
  };
}

export const calendarApi = {
  events: () => api.get<{ events: CalendarEvent[] }>("/api/calendar/events"),

  status: () => api.get<CalendarStatusResponse>("/api/calendar/status"),

  authUrl: (provider: CalendarProvider = "google") =>
    api.get<{ url?: string; codeVerifier?: string; state?: string; provider?: CalendarProvider }>(
      `/api/calendar/auth-url?provider=${provider}`
    ),

  exchange: (payload: {
    code: string;
    codeVerifier?: string;
    state?: string;
    provider?: CalendarProvider;
  }) => api.post<{ connected?: boolean; provider?: CalendarProvider }>("/api/calendar/exchange", payload),

  disconnect: (provider?: CalendarProvider) =>
    api.delete<void>(
      provider ? `/api/calendar/connection?provider=${provider}` : "/api/calendar/connection"
    ),
};

export const integrationsApi = {
  list: (workspaceId?: string | null) => {
    const wsQuery = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return api.get<{ integrations: IntegrationRecord[] }>(`/api/integrations${wsQuery}`);
  },

  save: (
    provider: IntegrationProvider,
    payload: {
      enabled: boolean;
      webhookUrl?: string | null;
      config?: Record<string, string>;
      workspaceId?: string;
    }
  ) => api.put<{ integration: IntegrationRecord }>(`/api/integrations/${provider}`, payload),

  test: (provider: IntegrationProvider, workspaceId?: string | null) => {
    const wsQuery = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return api.post<{ message?: string }>(`/api/integrations/${provider}/test${wsQuery}`);
  },

  delete: (provider: IntegrationProvider, workspaceId?: string | null) => {
    const wsQuery = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return api.delete<void>(`/api/integrations/${provider}${wsQuery}`);
  },
};

export const billingApi = {
  get: () => api.get<{ plan: "free" | "pro" | "team" }>("/api/billing"),

  invoices: () => api.get<{ invoices: InvoiceItem[] }>("/api/billing/invoices"),

  usage: () => api.get<UsageInfo>("/api/billing/usage"),

  checkout: (plan: "free" | "pro" | "team") =>
    api.post<{ checkoutUrl?: string; plan?: "free" | "pro" | "team" }>("/api/billing/checkout", {
      plan,
    }),

  portal: () =>
    api.post<{ portalUrl?: string; mode?: string; plan?: string }>("/api/billing/portal"),

  cancel: () => api.post<void>("/api/billing/cancel"),
};
