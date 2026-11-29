"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

interface IntegrationRecord {
  provider: string;
  enabled: boolean;
  webhookUrl: string | null;
}

function SettingsContent() {
  const searchParams = useSearchParams();
  const [integrations, setIntegrations] = useState<Record<string, IntegrationRecord>>({
    slack: { provider: "slack", enabled: false, webhookUrl: null },
    notion: { provider: "notion", enabled: false, webhookUrl: null },
  });
  const [slackWebhook, setSlackWebhook] = useState("");
  const [plan, setPlan] = useState<"free" | "pro" | "team">("free");
  const [calendarConnected, setCalendarConnected] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem("nudge_token");
    if (!token) return;

    const calToken = searchParams.get("calendar_token");
    if (calToken) {
      localStorage.setItem("nudge_google_token", calToken);
      setCalendarConnected(true);
    } else if (localStorage.getItem("nudge_google_token")) {
      setCalendarConnected(true);
    }

    const code = searchParams.get("code");
    const codeVerifier = sessionStorage.getItem("nudge_pkce_verifier");
    if (code) {
      fetch(`${API_URL}/api/calendar/exchange`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code, codeVerifier }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.access_token) {
            localStorage.setItem("nudge_google_token", data.access_token);
            setCalendarConnected(true);
            setStatusMsg("Google Calendar connected.");
          }
        })
        .catch(() => {});
    }

    fetch(`${API_URL}/api/integrations`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!Array.isArray(data?.integrations)) return;
        const map: Record<string, IntegrationRecord> = {};
        for (const item of data.integrations as IntegrationRecord[]) {
          map[item.provider] = item;
          if (item.provider === "slack" && item.webhookUrl) {
            setSlackWebhook(item.webhookUrl);
          }
        }
        setIntegrations((prev) => ({ ...prev, ...map }));
      })
      .catch(() => {});

    fetch(`${API_URL}/api/billing`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.plan) setPlan(data.plan);
      })
      .catch(() => {});
  }, [searchParams]);

  async function toggleIntegration(provider: "slack" | "notion") {
    const token = localStorage.getItem("nudge_token");
    if (!token) return;
    const current = integrations[provider];
    const nextEnabled = !current?.enabled;

    const res = await fetch(`${API_URL}/api/integrations/${provider}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        enabled: nextEnabled,
        ...(provider === "slack" ? { webhookUrl: slackWebhook || null } : {}),
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setIntegrations((prev) => ({ ...prev, [provider]: data.integration }));
      setStatusMsg(`${provider} ${nextEnabled ? "connected" : "disconnected"}.`);
    }
  }

  async function connectGoogleCalendar() {
    const token = localStorage.getItem("nudge_token");
    if (!token) return;
    const res = await fetch(`${API_URL}/api/calendar/auth-url`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setStatusMsg(data.error ?? "Google Calendar OAuth is not configured on the server.");
      return;
    }
    const data = await res.json();
    if (data.codeVerifier) {
      sessionStorage.setItem("nudge_pkce_verifier", data.codeVerifier);
    }
    if (data.url) {
      window.location.href = data.url;
    }
  }

  async function switchPlan(nextPlan: "free" | "pro" | "team") {
    const token = localStorage.getItem("nudge_token");
    if (!token) return;
    const res = await fetch(`${API_URL}/api/billing/checkout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ plan: nextPlan }),
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data.checkoutUrl) {
      window.location.href = data.checkoutUrl;
      return;
    }
    if (data.plan) {
      setPlan(data.plan);
      setStatusMsg(`Switched to ${data.plan} plan.`);
    }
  }

  return (
    <AppShell>
      <h1 className="text-2xl font-bold mb-1">Settings & Integrations</h1>
      <p className="text-sm text-zinc-400 mb-6">
        Connect workspace tools, sync Google Calendar, and manage your subscription plan.
      </p>

      {statusMsg && (
        <div className="mb-4 max-w-xl p-3 rounded-md border border-zinc-700 bg-zinc-900 text-xs text-zinc-200">
          {statusMsg}
        </div>
      )}

      <div className="space-y-4 max-w-xl mb-10">
        <div className="p-4 rounded-lg border border-zinc-800 bg-zinc-900/40 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-medium">Slack</h2>
              <p className="text-xs text-zinc-400">Post summaries to #meeting-notes</p>
            </div>
            <button
              onClick={() => toggleIntegration("slack")}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border ${
                integrations.slack?.enabled
                  ? "bg-indigo-600 border-indigo-500 text-white"
                  : "bg-zinc-900 border-zinc-700 text-zinc-400"
              }`}
            >
              {integrations.slack?.enabled ? "Connected" : "Connect"}
            </button>
          </div>
          <input
            type="url"
            placeholder="https://hooks.slack.com/services/..."
            value={slackWebhook}
            onChange={(e) => setSlackWebhook(e.target.value)}
            className="w-full px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded text-xs text-zinc-200 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="p-4 rounded-lg border border-zinc-800 bg-zinc-900/40 flex items-center justify-between">
          <div>
            <h2 className="font-medium">Notion</h2>
            <p className="text-xs text-zinc-400">Create a Notion page per meeting</p>
          </div>
          <button
            onClick={() => toggleIntegration("notion")}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border ${
              integrations.notion?.enabled
                ? "bg-indigo-600 border-indigo-500 text-white"
                : "bg-zinc-900 border-zinc-700 text-zinc-400"
            }`}
          >
            {integrations.notion?.enabled ? "Connected" : "Connect"}
          </button>
        </div>

        <div className="p-4 rounded-lg border border-zinc-800 bg-zinc-900/40 flex items-center justify-between">
          <div>
            <h2 className="font-medium">Google Calendar</h2>
            <p className="text-xs text-zinc-400">Import upcoming video meetings automatically</p>
          </div>
          <button
            onClick={connectGoogleCalendar}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border ${
              calendarConnected
                ? "bg-emerald-700 border-emerald-600 text-white"
                : "bg-zinc-900 border-zinc-700 text-zinc-300 hover:text-white"
            }`}
          >
            {calendarConnected ? "Reconnect" : "Connect Calendar"}
          </button>
        </div>
      </div>

      <h2 className="text-lg font-semibold mb-3">Subscription Plan</h2>
      <div className="grid sm:grid-cols-3 gap-3 max-w-xl">
        {(["free", "pro", "team"] as const).map((tier) => (
          <button
            key={tier}
            onClick={() => switchPlan(tier)}
            className={`p-4 rounded-lg border text-left transition-colors ${
              plan === tier
                ? "border-indigo-500 bg-indigo-950/30"
                : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700"
            }`}
          >
            <div className="font-semibold capitalize">{tier}</div>
            <div className="text-xs text-zinc-400 mt-1">
              {tier === "free" ? "$0 / mo" : tier === "pro" ? "$19 / mo" : "$49 / mo"}
            </div>
            {plan === tier && (
              <span className="inline-block mt-2 text-[11px] text-indigo-400 font-medium">
                Current plan
              </span>
            )}
          </button>
        ))}
      </div>
    </AppShell>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-zinc-400">Loading settings...</div>}>
      <SettingsContent />
    </Suspense>
  );
}
