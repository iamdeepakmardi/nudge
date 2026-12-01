"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { IntegrationRecord, SETTINGS_INPUT_CLASS } from "./types";

interface IntegrationsTabProps {
  activeWorkspaceId: string | null;
  integrations: Record<string, IntegrationRecord>;
  setIntegrations: React.Dispatch<React.SetStateAction<Record<string, IntegrationRecord>>>;
  calendarConnected: boolean;
  setCalendarConnected: (connected: boolean) => void;
  onReload: () => Promise<void>;
  onStatus: (msg: string) => void;
}

export function IntegrationsSettingsTab({
  activeWorkspaceId,
  integrations,
  setIntegrations,
  calendarConnected,
  setCalendarConnected,
  onReload,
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

  async function saveIntegration(
    provider: "slack" | "notion" | "hubspot",
    payload: { enabled: boolean; webhookUrl?: string | null; config?: Record<string, string> }
  ) {
    const res = await apiFetch(`/api/integrations/${provider}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setIntegrations((prev) => ({ ...prev, [provider]: data.integration }));
      onStatus(`${provider} settings saved.`);
    }
  }

  async function testIntegration(provider: "slack" | "notion" | "hubspot") {
    const wsQuery = activeWorkspaceId ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}` : "";
    const res = await apiFetch(`/api/integrations/${provider}/test${wsQuery}`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    onStatus(data.message ?? data.error ?? `Test completed for ${provider}`);
    await onReload();
  }

  async function deleteIntegration(provider: "slack" | "notion" | "hubspot") {
    const wsQuery = activeWorkspaceId ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}` : "";
    const res = await apiFetch(`/api/integrations/${provider}${wsQuery}`, { method: "DELETE" });
    if (res.ok) {
      onStatus(`${provider} disconnected.`);
      await onReload();
    }
  }

  async function connectGoogleCalendar() {
    const res = await apiFetch("/api/calendar/auth-url");
    if (!res.ok) return;
    const data = await res.json();
    if (data.codeVerifier) sessionStorage.setItem("nudge_pkce_verifier", data.codeVerifier);
    if (data.state) sessionStorage.setItem("nudge_oauth_state", data.state);
    if (data.url) window.location.assign(data.url);
  }

  async function disconnectGoogleCalendar() {
    const res = await apiFetch("/api/calendar/connection", { method: "DELETE" });
    if (res.ok) {
      setCalendarConnected(false);
      onStatus("Google Calendar disconnected.");
    } else {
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
            onClick={connectGoogleCalendar}
            className="bg-orange-600 hover:bg-orange-700 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
          >
            {calendarConnected ? "Reconnect" : "Connect Calendar"}
          </button>
          {calendarConnected && (
            <button
              onClick={disconnectGoogleCalendar}
              className="text-xs font-medium text-red-600 hover:underline px-2 py-2 cursor-pointer"
            >
              Disconnect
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
              checked={integrations.slack?.enabled ?? false}
              onChange={(e) =>
                void saveIntegration("slack", {
                  enabled: e.target.checked,
                  webhookUrl: slackWebhook || null,
                })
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
            onClick={() =>
              void saveIntegration("slack", {
                enabled: integrations.slack?.enabled ?? true,
                webhookUrl: slackWebhook || null,
              })
            }
            className="bg-orange-600 hover:bg-orange-700 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
          >
            Save
          </button>
          <button
            onClick={() => void testIntegration("slack")}
            className="bg-white hover:bg-stone-50 border border-stone-200 text-stone-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            Test Webhook
          </button>
          <button
            onClick={() => void deleteIntegration("slack")}
            className="bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            Disconnect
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
              checked={integrations.notion?.enabled ?? false}
              onChange={(e) =>
                void saveIntegration("notion", {
                  enabled: e.target.checked,
                  config: { notionApiKey, notionDatabaseId: notionDbId },
                })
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
            onClick={() =>
              void saveIntegration("notion", {
                enabled: integrations.notion?.enabled ?? true,
                webhookUrl: notionDbId || null,
                config: { notionApiKey, notionDatabaseId: notionDbId },
              })
            }
            className="bg-orange-600 hover:bg-orange-700 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
          >
            Save
          </button>
          <button
            onClick={() => void testIntegration("notion")}
            className="bg-white hover:bg-stone-50 border border-stone-200 text-stone-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            Test Connection
          </button>
          <button
            onClick={() => void deleteIntegration("notion")}
            className="bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            Disconnect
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
              checked={integrations.hubspot?.enabled ?? false}
              onChange={(e) =>
                void saveIntegration("hubspot", {
                  enabled: e.target.checked,
                  config: { hubspotAccessToken: hubspotToken },
                })
              }
              className="accent-orange-600"
            />
            Enabled
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="password"
            value={hubspotToken}
            onChange={(e) => setHubspotToken(e.target.value)}
            placeholder="HubSpot Private App Access Token"
            className={`flex-1 min-w-55 ${SETTINGS_INPUT_CLASS}`}
          />
          <button
            onClick={() =>
              void saveIntegration("hubspot", {
                enabled: integrations.hubspot?.enabled ?? true,
                config: { hubspotAccessToken: hubspotToken },
              })
            }
            className="bg-orange-600 hover:bg-orange-700 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs cursor-pointer"
          >
            Save
          </button>
          <button
            onClick={() => void testIntegration("hubspot")}
            className="bg-white hover:bg-stone-50 border border-stone-200 text-stone-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            Test Connection
          </button>
          <button
            onClick={() => void deleteIntegration("hubspot")}
            className="bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-medium text-sm px-3 py-2 rounded-lg cursor-pointer"
          >
            Disconnect
          </button>
        </div>
      </div>
    </div>
  );
}
