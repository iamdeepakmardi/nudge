"use client";

import { useMemo, useState } from "react";
import { Plug } from "lucide-react";
import { ApiError } from "@/lib/api/client";
import { Badge } from "@/components/ui/ui";
import { type IntegrationProvider } from "../api";
import {
  useDeleteIntegration,
  useSaveIntegration,
  useTestIntegration,
} from "../hooks/use-settings";
import { IntegrationRecord } from "../types";
import { GoogleCalendarCard } from "./integrations/google-calendar-card";
import {
  PROVIDERS,
  buildDrafts,
  buildProviderPayload,
  isProviderConfigured,
  providerName,
} from "./integrations/providers";
import { WorkspaceIntegrationCard } from "./integrations/workspace-integration-card";

interface IntegrationsTabProps {
  activeWorkspaceId: string | null;
  integrations: Record<string, IntegrationRecord>;
  calendarConnected: boolean;
  calendarProviders?: {
    google: { connected: boolean };
    microsoft: { connected: boolean };
  };
  onStatus: (msg: string) => void;
}

export function IntegrationsSettingsTab({
  activeWorkspaceId,
  integrations,
  calendarConnected,
  calendarProviders,
  onStatus,
}: IntegrationsTabProps) {
  const savedDrafts = useMemo(() => buildDrafts(integrations), [integrations]);
  const wsKey = activeWorkspaceId ?? "default";
  const [draftOverrides, setDraftOverrides] = useState<
    Record<string, Record<string, string> | undefined>
  >({});
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [cardFeedback, setCardFeedback] = useState<
    Record<string, { type: "success" | "error"; text: string } | undefined>
  >({});
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  const saveIntegrationMutation = useSaveIntegration(activeWorkspaceId);
  const testIntegrationMutation = useTestIntegration(activeWorkspaceId);
  const deleteIntegrationMutation = useDeleteIntegration(activeWorkspaceId);

  const expandedProvider = expandedKey?.startsWith(`${wsKey}:`)
    ? (expandedKey.slice(wsKey.length + 1) as IntegrationProvider)
    : null;

  function getDraft(provider: IntegrationProvider): Record<string, string> {
    return draftOverrides[`${wsKey}:${provider}`] ?? savedDrafts[provider];
  }

  function updateField(provider: IntegrationProvider, key: string, value: string) {
    const overrideKey = `${wsKey}:${provider}`;
    setDraftOverrides((prev) => ({
      ...prev,
      [overrideKey]: {
        ...(prev[overrideKey] ?? savedDrafts[provider]),
        [key]: value,
      },
    }));
  }

  function clearDraft(provider: IntegrationProvider) {
    const overrideKey = `${wsKey}:${provider}`;
    setDraftOverrides((prev) => {
      if (!(overrideKey in prev)) return prev;
      const next = { ...prev };
      delete next[overrideKey];
      return next;
    });
  }

  function isProviderDirty(provider: IntegrationProvider): boolean {
    const current = getDraft(provider);
    const saved = savedDrafts[provider];
    return Object.keys(saved).some((key) => (current[key] ?? "") !== (saved[key] ?? ""));
  }

  function setFeedback(
    provider: IntegrationProvider,
    value?: { type: "success" | "error"; text: string }
  ) {
    setCardFeedback((prev) => ({ ...prev, [`${wsKey}:${provider}`]: value }));
  }

  async function handleSave(
    provider: IntegrationProvider,
    enabled: boolean,
    actionType: "save" | "toggle" = "save"
  ) {
    setPendingAction(`${provider}:${actionType}`);
    setFeedback(provider, undefined);
    try {
      await saveIntegrationMutation.mutateAsync({
        provider,
        ...buildProviderPayload(provider, getDraft(provider), enabled),
      });
      clearDraft(provider);
      const msg =
        actionType === "toggle"
          ? `${providerName(provider)} ${enabled ? "enabled" : "paused"}.`
          : `${providerName(provider)} settings saved.`;
      setFeedback(provider, { type: "success", text: msg });
      onStatus(msg);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : `Failed to save ${providerName(provider)} settings.`;
      setFeedback(provider, { type: "error", text: msg });
      onStatus(msg);
    } finally {
      setPendingAction(null);
    }
  }

  async function handleTest(provider: IntegrationProvider) {
    setPendingAction(`${provider}:test`);
    setFeedback(provider, undefined);
    try {
      const data = await testIntegrationMutation.mutateAsync(provider);
      const msg = data.message ?? `Connection test passed for ${providerName(provider)}.`;
      setFeedback(provider, { type: "success", text: msg });
      onStatus(msg);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : `Failed to test ${providerName(provider)}.`;
      setFeedback(provider, { type: "error", text: msg });
      onStatus(msg);
    } finally {
      setPendingAction(null);
    }
  }

  async function handleDelete(provider: IntegrationProvider) {
    setPendingAction(`${provider}:delete`);
    setFeedback(provider, undefined);
    try {
      await deleteIntegrationMutation.mutateAsync(provider);
      clearDraft(provider);
      setExpandedKey((prev) => (prev === `${wsKey}:${provider}` ? null : prev));
      const msg = `${providerName(provider)} disconnected.`;
      setFeedback(provider, { type: "success", text: msg });
      onStatus(msg);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : `Failed to disconnect ${providerName(provider)}.`;
      setFeedback(provider, { type: "error", text: msg });
      onStatus(msg);
    } finally {
      setPendingAction(null);
    }
  }

  const activeWorkspaceCount = PROVIDERS.filter(
    (p) => isProviderConfigured(p.id, integrations[p.id]) && integrations[p.id]?.enabled
  ).length;

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-stone-900">Personal Account</h2>
            <p className="text-xs text-stone-500">
              Synced to your Motivecho user account across all workspaces.
            </p>
          </div>
          <Badge variant="stone">Personal</Badge>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <GoogleCalendarCard
            provider="google"
            connected={calendarProviders?.google.connected ?? calendarConnected}
            onStatus={onStatus}
          />
          <GoogleCalendarCard
            provider="microsoft"
            connected={calendarProviders?.microsoft.connected ?? false}
            onStatus={onStatus}
          />
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-stone-900">Workspace Integrations</h2>
            <p className="text-xs text-stone-500">
              Automatically route meeting summaries and action items for this workspace.
            </p>
          </div>
          <Badge variant={activeWorkspaceCount > 0 ? "orange" : "stone"}>
            <Plug className="h-3 w-3" />
            {activeWorkspaceCount} active
          </Badge>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {PROVIDERS.map((provider) => (
            <WorkspaceIntegrationCard
              key={provider.id}
              provider={provider}
              record={integrations[provider.id]}
              draft={getDraft(provider.id)}
              isDirty={isProviderDirty(provider.id)}
              isExpanded={expandedProvider === provider.id}
              pendingAction={pendingAction}
              feedback={cardFeedback[`${wsKey}:${provider.id}`]}
              onFieldChange={(key, value) => updateField(provider.id, key, value)}
              onExpand={() => setExpandedKey(`${wsKey}:${provider.id}`)}
              onClose={() => {
                clearDraft(provider.id);
                setExpandedKey(null);
              }}
              onSave={(enabled, actionType) => void handleSave(provider.id, enabled, actionType)}
              onTest={() => void handleTest(provider.id)}
              onDelete={() => void handleDelete(provider.id)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
