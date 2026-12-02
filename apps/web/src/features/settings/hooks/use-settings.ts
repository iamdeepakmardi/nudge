import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  billingApi,
  calendarApi,
  integrationsApi,
  type IntegrationProvider,
} from "../api";
import { queryKeys } from "@/lib/query-keys";

export function useCalendarEvents() {
  return useQuery({
    queryKey: queryKeys.calendar.events,
    queryFn: () => calendarApi.events(),
    retry: false,
  });
}

export function useCalendarStatus(enabled = true) {
  return useQuery({
    queryKey: queryKeys.calendar.status,
    queryFn: () => calendarApi.status(),
    enabled,
    retry: false,
  });
}

export function useDisconnectCalendar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: calendarApi.disconnect,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.calendar.status }),
  });
}

export function useIntegrations(workspaceId?: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.integrations.list(workspaceId),
    queryFn: () => integrationsApi.list(workspaceId),
    enabled,
  });
}

export function useSaveIntegration(workspaceId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      provider,
      ...payload
    }: {
      provider: IntegrationProvider;
      enabled: boolean;
      webhookUrl?: string | null;
      config?: Record<string, string>;
    }) =>
      integrationsApi.save(provider, {
        ...payload,
        ...(workspaceId ? { workspaceId } : {}),
      }),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: queryKeys.integrations.list(workspaceId) }),
  });
}

export function useTestIntegration(workspaceId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (provider: IntegrationProvider) => integrationsApi.test(provider, workspaceId),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: queryKeys.integrations.list(workspaceId) }),
  });
}

export function useDeleteIntegration(workspaceId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (provider: IntegrationProvider) => integrationsApi.delete(provider, workspaceId),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: queryKeys.integrations.list(workspaceId) }),
  });
}

export function useBilling(enabled = true) {
  return useQuery({
    queryKey: queryKeys.billing.plan,
    queryFn: () => billingApi.get(),
    enabled,
  });
}

export function useBillingInvoices(enabled = true) {
  return useQuery({
    queryKey: queryKeys.billing.invoices,
    queryFn: () => billingApi.invoices(),
    enabled,
  });
}

export function useBillingUsage(enabled = true) {
  return useQuery({
    queryKey: queryKeys.billing.usage,
    queryFn: () => billingApi.usage(),
    enabled,
  });
}

export function useCheckoutPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: billingApi.checkout,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.billing.plan });
      qc.invalidateQueries({ queryKey: queryKeys.billing.usage });
      qc.invalidateQueries({ queryKey: queryKeys.billing.invoices });
    },
  });
}

export function useCancelSubscription() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: billingApi.cancel,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.billing.plan });
      qc.invalidateQueries({ queryKey: queryKeys.billing.usage });
      qc.invalidateQueries({ queryKey: queryKeys.billing.invoices });
    },
  });
}
