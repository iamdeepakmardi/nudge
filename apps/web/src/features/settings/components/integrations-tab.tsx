"use client";

import { useState } from "react";
import {
  useDeleteIntegration,
  useDisconnectCalendar,
  useSaveIntegration,
  useTestIntegration,
} from "../hooks/use-settings";
import { ApiError } from "@/lib/api/client";
import { calendarApi } from "../api";
import { Spinner } from "@/components/ui/ui";
import { IntegrationRecord, SETTINGS_INPUT_CLASS } from "../types";

interface IntegrationsTabProps {
  activeWorkspaceId: string | null;
  integrations: Record<string, IntegrationRecord>;
  calendarConnected: boolean;
  onStatus: (msg: string) => void;
}

export function IntegrationsSettingsTab({
  activeWorkspaceId,
  integrations,
  calendarConnected,
  onStatus,
}: IntegrationsTabProps) {
  const [slackWebhook, setSlackWebhook] = useState(integrations.slack?.webhookUrl ?? "");
  const [notionApiKey, setNotionApiKey] = useState(integrations.notion?.config?.notionApiKey ?? "");
  const [notionDbId, setNotionDbId] = useState(
    integrations.notion?.config?.notionDatabaseId ?? integrations.notion?.webhookUrl ?? ""
  );
  const [hubspotToken, setHubspotToken] = useState(
    integrations.hubspot?.config?.hubspotAccessToken ?? ""
  );
  const [hubspotDealId, setHubspotDealId] = useState(
    integrations.hubspot?.config?.hubspotDealId ?? ""
  );

  const saveIntegrationMutation = useSaveIntegration(activeWorkspaceId);
  const testIntegrationMutation = useTestIntegration(activeWorkspaceId);
  const deleteIntegrationMutation = useDeleteIntegration(activeWorkspaceId);
  const disconnectCalendarMutation = useDisconnectCalendar();
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [connectingCalendar, setConnectingCalendar] = useState(false);

  const disconnectingCalendar = disconnectCalendarMutation.isPending;

  async function saveIntegration(
    provider: "slack" | "notion" | "hubspot",
    payload: { enabled: boolean; webhookUrl?: string | null; config?: Record<string, string> },
    actionType: "save" | "toggle" = "save"
  ) {
    setPendingAction(`${provider}:${actionType}`);
    try {
      await saveIntegrationMutation.mutateAsync({ provider, ...payload });
      onStatus(`${provider} settings saved.`);
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : `Failed to save ${provider} settings.`);
    } finally {
      setPendingAction(null);
    }
  }

  async function testIntegration(provider: "slack" | "notion" | "hubspot") {
    setPendingAction(`${provider}:test`);
    try {
      const data = await testIntegrationMutation.mutateAsync(provider);
      onStatus(data.message ?? `Test completed for ${provider}`);
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : `Failed to test ${provider}`);
    } finally {
      setPendingAction(null);
    }
  }

  async function deleteIntegration(provider: "slack" | "notion" | "hubspot") {
    setPendingAction(`${provider}:delete`);
    try {
      await deleteIntegrationMutation.mutateAsync(provider);
      onStatus(`${provider} disconnected.`);
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : `Failed to disconnect ${provider}.`);
    } finally {
      setPendingAction(null);
    }
  }

  async function connectGoogleCalendar() {
    setConnectingCalendar(true);
    try {
      const data = await calendarApi.authUrl();
      if (data.codeVerifier) sessionStorage.setItem("nudge_pkce_verifier", data.codeVerifier);
      if (data.state) sessionStorage.setItem("nudge_oauth_state", data.state);
      if (data.url) window.location.assign(data.url);
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to start Google Calendar auth.");
    } finally {
      setConnectingCalendar(false);
    }
  }

  async function disconnectGoogleCalendar() {
    try {
      await disconnectCalendarMutation.mutateAsync();
      onStatus("Google Calendar disconnected.");
    } catch {
      onStatus("Failed to disconnect Google Calendar.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-semibold text-stone-900">Google Calendar</h2>
            {calendarConnected && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                Connected
              </span>
            )}
          </div>
          <p className="text-xs text-stone-500 mt-1">
            {calendarConnected
              ? "Connected — upcoming meetings appear on your dashboard."
              : "Connect your Google Calendar to auto-detect upcoming Meet and Zoom calls."}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => void connectGoogleCalendar()}
            disabled={connectingCalendar || disconnectingCalendar}
            className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
          >
            {connectingCalendar && <Spinner />}
            {connectingCalendar ? "Connecting..." : calendarConnected ? "Reconnect" : "Connect Calendar"}
          </button>
          {calendarConnected && (
            <button
              onClick={() => void disconnectGoogleCalendar()}
              disabled={connectingCalendar || disconnectingCalendar}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:underline disabled:opacity-50 px-2 py-2 cursor-pointer"
            >
              {disconnectingCalendar && <Spinner className="h-3 w-3" />}
              {disconnectingCalendar ? "Disconnecting..." : "Disconnect"}
            </button>
          )}
        </div>
      </div>

      <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-stone-900">Slack</h2>
            <p className="text-xs text-stone-500">
              Post executive summaries and action items to a Slack channel
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer">
            <input
              type="checkbox"
              disabled={pendingAction?.startsWith("slack:")}
              checked={integrations.slack?.enabled ?? false}
              onChange={(e) =>
                void saveIntegration(
                  "slack",
                  {
                    enabled: e.target.checked,
                    webhookUrl: slackWebhook || null,
                  },
                  "toggle"
                )
              }
              className="accent-orange-600"
            />
            Enabled
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="url"
            value={slackWebhook}
            onChange={(e) => setSlackWebhook(e.target.value)}
            placeholder="https://hooks.slack.com/services/..."
            className={`flex-1 min-w-55 ${SETTINGS_INPUT_CLASS}`}
          />
          <button
            disabled={pendingAction?.startsWith("slack:")}
            onClick={() =>
              void saveIntegration("slack", {
                enabled: integrations.slack?.enabled ?? true,
                webhookUrl: slackWebhook || null,
              })
            }
            className="inline-flex items-center gap-1.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
          >
            {pendingAction === "slack:save" && <Spinner />}
            {pendingAction === "slack:save" ? "Saving..." : "Save"}
          </button>
          <button
            disabled={pendingAction?.startsWith("slack:")}
            onClick={() => void testIntegration("slack")}
            className="inline-flex items-center gap-1.5 bg-white hover:bg-stone-50 disabled:opacity-50 border border-stone-200 text-stone-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            {pendingAction === "slack:test" && <Spinner className="h-3.5 w-3.5" />}
            {pendingAction === "slack:test" ? "Testing..." : "Test Webhook"}
          </button>
          <button
            disabled={pendingAction?.startsWith("slack:")}
            onClick={() => void deleteIntegration("slack")}
            className="inline-flex items-center gap-1.5 bg-red-50 hover:bg-red-100 disabled:opacity-50 border border-red-200 text-red-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            {pendingAction === "slack:delete" && <Spinner className="h-3.5 w-3.5" />}
            {pendingAction === "slack:delete" ? "Disconnecting..." : "Disconnect"}
          </button>
        </div>
      </div>

      <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-stone-900">Notion</h2>
            <p className="text-xs text-stone-500">
              Sync meeting pages &amp; action items to a Notion database
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer">
            <input
              type="checkbox"
              disabled={pendingAction?.startsWith("notion:")}
              checked={integrations.notion?.enabled ?? false}
              onChange={(e) =>
                void saveIntegration(
                  "notion",
                  {
                    enabled: e.target.checked,
                    config: { notionApiKey, notionDatabaseId: notionDbId },
                  },
                  "toggle"
                )
              }
              className="accent-orange-600"
            />
            Enabled
          </label>
        </div>
        <div className="grid sm:grid-cols-2 gap-2">
          <input
            type="password"
            value={notionApiKey}
            onChange={(e) => setNotionApiKey(e.target.value)}
            placeholder="Notion Integration Token (secret_...)"
            className={SETTINGS_INPUT_CLASS}
          />
          <input
            type="text"
            value={notionDbId}
            onChange={(e) => setNotionDbId(e.target.value)}
            placeholder="Notion Database ID"
            className={SETTINGS_INPUT_CLASS}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={pendingAction?.startsWith("notion:")}
            onClick={() =>
              void saveIntegration("notion", {
                enabled: integrations.notion?.enabled ?? true,
                webhookUrl: notionDbId || null,
                config: { notionApiKey, notionDatabaseId: notionDbId },
              })
            }
            className="inline-flex items-center gap-1.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
          >
            {pendingAction === "notion:save" && <Spinner />}
            {pendingAction === "notion:save" ? "Saving..." : "Save"}
          </button>
          <button
            disabled={pendingAction?.startsWith("notion:")}
            onClick={() => void testIntegration("notion")}
            className="inline-flex items-center gap-1.5 bg-white hover:bg-stone-50 disabled:opacity-50 border border-stone-200 text-stone-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            {pendingAction === "notion:test" && <Spinner className="h-3.5 w-3.5" />}
            {pendingAction === "notion:test" ? "Testing..." : "Test Connection"}
          </button>
          <button
            disabled={pendingAction?.startsWith("notion:")}
            onClick={() => void deleteIntegration("notion")}
            className="inline-flex items-center gap-1.5 bg-red-50 hover:bg-red-100 disabled:opacity-50 border border-red-200 text-red-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            {pendingAction === "notion:delete" && <Spinner className="h-3.5 w-3.5" />}
            {pendingAction === "notion:delete" ? "Disconnecting..." : "Disconnect"}
          </button>
        </div>
      </div>

      <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-stone-900">HubSpot CRM</h2>
            <p className="text-xs text-stone-500">
              Log AI meeting notes &amp; decisions directly to HubSpot CRM
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer">
            <input
              type="checkbox"
              disabled={pendingAction?.startsWith("hubspot:")}
              checked={integrations.hubspot?.enabled ?? false}
              onChange={(e) =>
                void saveIntegration(
                  "hubspot",
                  {
                    enabled: e.target.checked,
                    config: {
                      hubspotAccessToken: hubspotToken,
                      ...(hubspotDealId.trim() ? { hubspotDealId: hubspotDealId.trim() } : {}),
                    },
                  },
                  "toggle"
                )
              }
              className="accent-orange-600"
            />
            Enabled
          </label>
        </div>
        <div className="grid sm:grid-cols-2 gap-2">
          <input
            type="password"
            value={hubspotToken}
            onChange={(e) => setHubspotToken(e.target.value)}
            placeholder="HubSpot Private App Access Token"
            className={SETTINGS_INPUT_CLASS}
          />
          <input
            type="text"
            value={hubspotDealId}
            onChange={(e) => setHubspotDealId(e.target.value)}
            placeholder="HubSpot Deal ID (optional)"
            className={SETTINGS_INPUT_CLASS}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={pendingAction?.startsWith("hubspot:")}
            onClick={() =>
              void saveIntegration("hubspot", {
                enabled: integrations.hubspot?.enabled ?? true,
                config: {
                  hubspotAccessToken: hubspotToken,
                  ...(hubspotDealId.trim() ? { hubspotDealId: hubspotDealId.trim() } : {}),
                },
              })
            }
            className="inline-flex items-center gap-1.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
          >
            {pendingAction === "hubspot:save" && <Spinner />}
            {pendingAction === "hubspot:save" ? "Saving..." : "Save"}
          </button>
          <button
            disabled={pendingAction?.startsWith("hubspot:")}
            onClick={() => void testIntegration("hubspot")}
            className="inline-flex items-center gap-1.5 bg-white hover:bg-stone-50 disabled:opacity-50 border border-stone-200 text-stone-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            {pendingAction === "hubspot:test" && <Spinner className="h-3.5 w-3.5" />}
            {pendingAction === "hubspot:test" ? "Testing..." : "Test Connection"}
          </button>
          <button
            disabled={pendingAction?.startsWith("hubspot:")}
            onClick={() => void deleteIntegration("hubspot")}
            className="inline-flex items-center gap-1.5 bg-red-50 hover:bg-red-100 disabled:opacity-50 border border-red-200 text-red-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            {pendingAction === "hubspot:delete" && <Spinner className="h-3.5 w-3.5" />}
            {pendingAction === "hubspot:delete" ? "Disconnecting..." : "Disconnect"}
          </button>
        </div>
      </div>
    </div>
  );
}
