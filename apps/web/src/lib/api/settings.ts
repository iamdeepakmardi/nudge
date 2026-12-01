import { api } from "./client";
import type { CalendarEvent } from "@/components/dashboard/types";
import type { IntegrationRecord, InvoiceItem, UsageInfo } from "@/components/settings/types";

export type IntegrationProvider = "slack" | "notion" | "hubspot";

export const calendarApi = {
  events: () => api.get<{ events: CalendarEvent[] }>("/api/calendar/events"),

  status: () => api.get<{ connected: boolean }>("/api/calendar/status"),

  authUrl: () =>
    api.get<{ url?: string; codeVerifier?: string; state?: string }>("/api/calendar/auth-url"),

  exchange: (payload: { code: string; codeVerifier?: string; state?: string }) =>
    api.post<{ connected?: boolean }>("/api/calendar/exchange", payload),

  disconnect: () => api.delete<void>("/api/calendar/connection"),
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
