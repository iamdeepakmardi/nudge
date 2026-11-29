"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { apiFetch } from "@/lib/api";

interface IntegrationRecord {
  provider: string;
  enabled: boolean;
  webhookUrl: string | null;
  config?: {
    notionApiKey?: string;
    notionDatabaseId?: string;
    hubspotAccessToken?: string;
  } | null;
  lastTestStatus?: string | null;
}

interface WorkspaceMemberItem {
  id: string;
  role: "owner" | "admin" | "member" | "viewer";
  user: { id: string; name: string; email: string };
}

interface WorkspaceItem {
  id: string;
  name: string;
  owner: { id: string; name: string; email: string };
  members: WorkspaceMemberItem[];
}

interface InvoiceItem {
  id: string;
  amountCents: number;
  currency: string;
  status: string;
  description?: string | null;
  createdAt: string;
}

interface UsageInfo {
  plan: "free" | "pro" | "team";
  meetingsUsed: number;
  meetingsLimit: number;
  minutesUsed: number;
  minutesLimit: number;
}

function SettingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Profile
  const [profileName, setProfileName] = useState("");
  const [profileEmail, setProfileEmail] = useState("");

  // Workspace RBAC
  const [workspaces, setWorkspaces] = useState<WorkspaceItem[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "member" | "viewer">("member");

  // Integrations
  const [integrations, setIntegrations] = useState<Record<string, IntegrationRecord>>({
    slack: { provider: "slack", enabled: false, webhookUrl: null },
    notion: { provider: "notion", enabled: false, webhookUrl: null },
    hubspot: { provider: "hubspot", enabled: false, webhookUrl: null },
  });
  const [slackWebhook, setSlackWebhook] = useState("");
  const [notionApiKey, setNotionApiKey] = useState("");
  const [notionDbId, setNotionDbId] = useState("");
  const [hubspotToken, setHubspotToken] = useState("");

  // Billing & Calendar
  const [plan, setPlan] = useState<"free" | "pro" | "team">("free");
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [calendarConnected, setCalendarConnected] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [meRes, wsRes, intRes, billRes, invRes, usageRes] = await Promise.all([
      apiFetch("/auth/me"),
      apiFetch("/api/workspaces"),
      apiFetch("/api/integrations"),
      apiFetch("/api/billing"),
      apiFetch("/api/billing/invoices"),
      apiFetch("/api/billing/usage"),
    ]);

    if (meRes.ok) {
      const data = await meRes.json();
      if (data?.user) {
        setProfileName(data.user.name ?? "");
        setProfileEmail(data.user.email ?? "");
      }
    }
    if (wsRes.ok) {
      const data = await wsRes.json();
      if (Array.isArray(data?.workspaces)) setWorkspaces(data.workspaces);
    }
    if (intRes.ok) {
      const data = await intRes.json();
      if (Array.isArray(data?.integrations)) {
        const map: Record<string, IntegrationRecord> = {};
        for (const item of data.integrations as IntegrationRecord[]) {
          map[item.provider] = item;
          if (item.provider === "slack" && item.webhookUrl) setSlackWebhook(item.webhookUrl);
          if (item.provider === "notion") {
            if (item.config?.notionApiKey) setNotionApiKey(item.config.notionApiKey);
            if (item.config?.notionDatabaseId) setNotionDbId(item.config.notionDatabaseId);
            else if (item.webhookUrl) setNotionDbId(item.webhookUrl);
          }
          if (item.provider === "hubspot" && item.config?.hubspotAccessToken) {
            setHubspotToken(item.config.hubspotAccessToken);
          }
        }
        setIntegrations((prev) => ({ ...prev, ...map }));
      }
    }
    if (billRes.ok) {
      const data = await billRes.json();
      if (data?.plan) setPlan(data.plan);
    }
    if (invRes.ok) {
      const data = await invRes.json();
      if (Array.isArray(data?.invoices)) setInvoices(data.invoices);
    }
    if (usageRes.ok) {
      const data = await usageRes.json();
      if (data?.plan) setUsage(data);
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("nudge_token");
    if (!token) return;

    const code = searchParams.get("code");
    const urlState = searchParams.get("state");
    const calendarParam = searchParams.get("calendar");

    if (code) {
      const codeVerifier = sessionStorage.getItem("nudge_pkce_verifier") ?? undefined;
      const storedState = sessionStorage.getItem("nudge_oauth_state") ?? undefined;
      const state = urlState ?? storedState;

      apiFetch("/api/calendar/exchange", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, codeVerifier, state }),
      })
        .then(async (r) => {
          const data = await r.json().catch(() => ({}));
          if (!r.ok) {
            setStatusMsg(data.error ?? "Failed to connect Google Calendar.");
            return;
          }
          if (data?.connected) {
            setCalendarConnected(true);
            setStatusMsg("Google Calendar connected.");
          }
        })
        .catch(() => setStatusMsg("Failed to connect Google Calendar."))
        .finally(() => {
          sessionStorage.removeItem("nudge_pkce_verifier");
          sessionStorage.removeItem("nudge_oauth_state");
          router.replace("/settings");
        });
    } else {
      apiFetch("/api/calendar/status")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (typeof data?.connected === "boolean") setCalendarConnected(data.connected);
          if (calendarParam === "connected") {
            setCalendarConnected(true);
            setStatusMsg("Google Calendar connected.");
            router.replace("/settings");
          }
        })
        .catch(() => {});
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAll();
  }, [router, searchParams, loadAll]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch("/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: profileName, email: profileEmail }),
    });
    const data = await res.json().catch(() => ({}));
    setStatusMsg(res.ok ? "Profile updated." : (data.error ?? "Failed to update profile."));
  }

  async function inviteMember(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch("/api/workspaces/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setInviteEmail("");
      setStatusMsg("Workspace member added.");
      await loadAll();
    } else {
      setStatusMsg(data.error ?? "Failed to add member.");
    }
  }

  async function updateMemberRole(memberId: string, role: "admin" | "member" | "viewer") {
    const res = await apiFetch(`/api/workspaces/members/${memberId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    if (res.ok) await loadAll();
  }

  async function removeMember(memberId: string) {
    const res = await apiFetch(`/api/workspaces/members/${memberId}`, { method: "DELETE" });
    if (res.ok) await loadAll();
  }

  async function saveIntegration(
    provider: "slack" | "notion" | "hubspot",
    payload: { enabled: boolean; webhookUrl?: string | null; config?: Record<string, string> }
  ) {
    const res = await apiFetch(`/api/integrations/${provider}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = await res.json();
      setIntegrations((prev) => ({ ...prev, [provider]: data.integration }));
      setStatusMsg(`${provider} settings saved.`);
    }
  }

  async function testIntegration(provider: "slack" | "notion" | "hubspot") {
    const res = await apiFetch(`/api/integrations/${provider}/test`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setStatusMsg(data.message ?? data.error ?? `Test completed for ${provider}`);
    await loadAll();
  }

  async function deleteIntegration(provider: "slack" | "notion" | "hubspot") {
    const res = await apiFetch(`/api/integrations/${provider}`, { method: "DELETE" });
    if (res.ok) {
      setStatusMsg(`${provider} disconnected.`);
      await loadAll();
    }
  }

  async function changePlan(nextPlan: "free" | "pro" | "team") {
    const res = await apiFetch("/api/billing/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan: nextPlan }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }
      setPlan(data.plan ?? nextPlan);
      setStatusMsg(`Switched to ${nextPlan} plan.`);
      await loadAll();
    }
  }

  async function openBillingPortal() {
    const res = await apiFetch("/api/billing/portal", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (data.portalUrl) {
      window.location.href = data.portalUrl;
    } else {
      setStatusMsg(`Billing portal active in ${data.mode ?? "local"} mode (Plan: ${data.plan ?? plan}).`);
    }
  }

  async function cancelSubscription() {
    const res = await apiFetch("/api/billing/cancel", { method: "POST" });
    if (res.ok) {
      setStatusMsg("Subscription cancelled and reverted to free plan.");
      await loadAll();
    }
  }

  async function connectGoogleCalendar() {
    const res = await apiFetch("/api/calendar/auth-url");
    if (!res.ok) return;
    const data = await res.json();
    if (data.codeVerifier) sessionStorage.setItem("nudge_pkce_verifier", data.codeVerifier);
    if (data.state) sessionStorage.setItem("nudge_oauth_state", data.state);
    if (data.url) window.location.href = data.url;
  }

  const primaryWorkspace = workspaces[0];

  return (
    <AppShell>
      <div className="max-w-3xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Settings</h1>
          <p className="text-sm text-zinc-400">
            Manage profile, workspace members, integrations, and billing
          </p>
        </div>

        {statusMsg && (
          <div className="border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-sm rounded-lg px-4 py-2.5">
            {statusMsg}
          </div>
        )}

        {/* Profile */}
        <form onSubmit={saveProfile} className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5 space-y-3">
          <h2 className="font-semibold">Profile</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="Name"
              className="px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm"
            />
            <input
              type="email"
              value={profileEmail}
              onChange={(e) => setProfileEmail(e.target.value)}
              placeholder="Email"
              className="px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm"
            />
          </div>
          <button
            type="submit"
            className="bg-indigo-600 hover:bg-indigo-500 text-white text-sm px-4 py-2 rounded-md"
          >
            Save Profile
          </button>
        </form>

        {/* Workspace Team Members */}
        {primaryWorkspace && (
          <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="font-semibold">{primaryWorkspace.name} — Team & RBAC</h2>
              <p className="text-xs text-zinc-400">
                Owner: {primaryWorkspace.owner.name} ({primaryWorkspace.owner.email})
              </p>
            </div>
            <form onSubmit={inviteMember} className="flex flex-wrap gap-2">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@company.com"
                className="flex-1 min-w-[200px] px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as "admin" | "member" | "viewer")}
                className="px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm"
              >
                <option value="admin">Admin</option>
                <option value="member">Member</option>
                <option value="viewer">Viewer</option>
              </select>
              <button
                type="submit"
                className="bg-indigo-600 hover:bg-indigo-500 text-white text-sm px-4 py-2 rounded-md"
              >
                Add Member
              </button>
            </form>
            {primaryWorkspace.members.length > 0 && (
              <div className="space-y-2">
                {primaryWorkspace.members.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 text-sm bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2"
                  >
                    <div>
                      <span className="font-medium">{m.user.name}</span>{" "}
                      <span className="text-xs text-zinc-500">({m.user.email})</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={m.role}
                        onChange={(e) =>
                          void updateMemberRole(m.id, e.target.value as "admin" | "member" | "viewer")
                        }
                        className="px-2 py-1 bg-zinc-900 border border-zinc-700 rounded text-xs"
                      >
                        <option value="admin">admin</option>
                        <option value="member">member</option>
                        <option value="viewer">viewer</option>
                      </select>
                      <button
                        onClick={() => void removeMember(m.id)}
                        className="text-xs text-red-400 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Google Calendar */}
        <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-semibold">Google Calendar</h2>
            <p className="text-xs text-zinc-400 mt-1">
              {calendarConnected
                ? "Connected — upcoming meetings appear on your dashboard."
                : "Connect your Google Calendar to auto-detect upcoming Meet and Zoom calls."}
            </p>
          </div>
          <button
            onClick={connectGoogleCalendar}
            className="bg-zinc-800 hover:bg-zinc-700 text-sm px-4 py-2 rounded-md shrink-0"
          >
            {calendarConnected ? "Reconnect" : "Connect Calendar"}
          </button>
        </div>

        {/* Slack */}
        <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold">Slack</h2>
              <p className="text-xs text-zinc-400">
                Post executive summaries and action items to a Slack channel
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={integrations.slack?.enabled ?? false}
                onChange={(e) =>
                  void saveIntegration("slack", {
                    enabled: e.target.checked,
                    webhookUrl: slackWebhook || null,
                  })
                }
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
              className="flex-1 min-w-[220px] px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm"
            />
            <button
              onClick={() =>
                void saveIntegration("slack", {
                  enabled: integrations.slack?.enabled ?? true,
                  webhookUrl: slackWebhook || null,
                })
              }
              className="bg-indigo-600 hover:bg-indigo-500 text-white text-sm px-4 py-2 rounded-md"
            >
              Save
            </button>
            <button
              onClick={() => void testIntegration("slack")}
              className="bg-zinc-800 hover:bg-zinc-700 text-sm px-3 py-2 rounded-md"
            >
              Test Webhook
            </button>
            <button
              onClick={() => void deleteIntegration("slack")}
              className="bg-red-950/60 hover:bg-red-900/60 text-red-300 text-sm px-3 py-2 rounded-md"
            >
              Disconnect
            </button>
          </div>
        </div>

        {/* Notion */}
        <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold">Notion</h2>
              <p className="text-xs text-zinc-400">
                Sync meeting pages & action items to a Notion database
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={integrations.notion?.enabled ?? false}
                onChange={(e) =>
                  void saveIntegration("notion", {
                    enabled: e.target.checked,
                    config: { notionApiKey, notionDatabaseId: notionDbId },
                  })
                }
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
              className="px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm"
            />
            <input
              type="text"
              value={notionDbId}
              onChange={(e) => setNotionDbId(e.target.value)}
              placeholder="Notion Database ID"
              className="px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button
              onClick={() =>
                void saveIntegration("notion", {
                  enabled: integrations.notion?.enabled ?? true,
                  webhookUrl: notionDbId || null,
                  config: { notionApiKey, notionDatabaseId: notionDbId },
                })
              }
              className="bg-indigo-600 hover:bg-indigo-500 text-white text-sm px-4 py-2 rounded-md"
            >
              Save
            </button>
            <button
              onClick={() => void testIntegration("notion")}
              className="bg-zinc-800 hover:bg-zinc-700 text-sm px-3 py-2 rounded-md"
            >
              Test Connection
            </button>
            <button
              onClick={() => void deleteIntegration("notion")}
              className="bg-red-950/60 hover:bg-red-900/60 text-red-300 text-sm px-3 py-2 rounded-md"
            >
              Disconnect
            </button>
          </div>
        </div>

        {/* HubSpot */}
        <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold">HubSpot CRM</h2>
              <p className="text-xs text-zinc-400">
                Log AI meeting notes & decisions directly to HubSpot CRM
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={integrations.hubspot?.enabled ?? false}
                onChange={(e) =>
                  void saveIntegration("hubspot", {
                    enabled: e.target.checked,
                    config: { hubspotAccessToken: hubspotToken },
                  })
                }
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
              className="flex-1 min-w-[220px] px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-md text-sm"
            />
            <button
              onClick={() =>
                void saveIntegration("hubspot", {
                  enabled: integrations.hubspot?.enabled ?? true,
                  config: { hubspotAccessToken: hubspotToken },
                })
              }
              className="bg-indigo-600 hover:bg-indigo-500 text-white text-sm px-4 py-2 rounded-md"
            >
              Save
            </button>
            <button
              onClick={() => void testIntegration("hubspot")}
              className="bg-zinc-800 hover:bg-zinc-700 text-sm px-3 py-2 rounded-md"
            >
              Test Connection
            </button>
            <button
              onClick={() => void deleteIntegration("hubspot")}
              className="bg-red-950/60 hover:bg-red-900/60 text-red-300 text-sm px-3 py-2 rounded-md"
            >
              Disconnect
            </button>
          </div>
        </div>

        {/* Billing, Usage & Invoices */}
        <div className="border border-zinc-800 bg-zinc-900/50 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold">Billing & Usage</h2>
              <p className="text-xs text-zinc-400">
                Current plan: <span className="text-white capitalize font-medium">{plan}</span>
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => void openBillingPortal()}
                className="text-xs bg-zinc-800 hover:bg-zinc-700 px-3 py-1.5 rounded-md"
              >
                Billing Portal
              </button>
              {plan !== "free" && (
                <button
                  onClick={() => void cancelSubscription()}
                  className="text-xs bg-red-950/60 hover:bg-red-900/60 text-red-300 px-3 py-1.5 rounded-md"
                >
                  Cancel Plan
                </button>
              )}
            </div>
          </div>

          {usage && (
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-zinc-950/60 border border-zinc-800">
                <div className="flex justify-between mb-1">
                  <span className="text-zinc-400">Meetings</span>
                  <span>
                    {usage.meetingsUsed} / {usage.meetingsLimit}
                  </span>
                </div>
                <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-500"
                    style={{
                      width: `${Math.min(100, (usage.meetingsUsed / Math.max(1, usage.meetingsLimit)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
              <div className="p-3 rounded-lg bg-zinc-950/60 border border-zinc-800">
                <div className="flex justify-between mb-1">
                  <span className="text-zinc-400">Minutes Transcribed</span>
                  <span>
                    {usage.minutesUsed} / {usage.minutesLimit}
                  </span>
                </div>
                <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500"
                    style={{
                      width: `${Math.min(100, (usage.minutesUsed / Math.max(1, usage.minutesLimit)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            {(["free", "pro", "team"] as const).map((tier) => (
              <button
                key={tier}
                onClick={() => void changePlan(tier)}
                className={`p-3 rounded-lg border text-left transition-colors ${
                  plan === tier
                    ? "border-indigo-500 bg-indigo-500/10"
                    : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-700"
                }`}
              >
                <p className="font-medium capitalize text-sm">{tier}</p>
                <p className="text-xs text-zinc-400 mt-1">
                  {tier === "free" ? "$0/mo" : tier === "pro" ? "$19/mo" : "$49/mo"}
                </p>
              </button>
            ))}
          </div>

          {invoices.length > 0 && (
            <div className="pt-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                Recent Invoices
              </h3>
              <div className="space-y-1.5 text-xs">
                {invoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between px-3 py-2 rounded bg-zinc-950/60 border border-zinc-800"
                  >
                    <span>{inv.description ?? "Subscription"}</span>
                    <span className="text-zinc-400">
                      ${(inv.amountCents / 100).toFixed(2)} {inv.currency} ·{" "}
                      <span className="text-emerald-400 capitalize">{inv.status}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 text-zinc-400 flex items-center justify-center text-sm">
          Loading settings...
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
