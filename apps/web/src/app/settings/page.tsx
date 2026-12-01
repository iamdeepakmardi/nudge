"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { useWorkspace } from "@/components/workspace-context";
import { BillingSettingsTab } from "@/components/settings/billing-tab";
import { IntegrationsSettingsTab } from "@/components/settings/integrations-tab";
import { ProfileSettingsTab } from "@/components/settings/profile-tab";
import { IntegrationRecord, InvoiceItem, SettingsTab, UsageInfo } from "@/components/settings/types";
import { WorkspaceSettingsTab } from "@/components/settings/workspace-tab";
import { apiFetch } from "@/lib/api";
import { Building2, CreditCard, Plug, User, X } from "lucide-react";

const SETTINGS_TABS: {
  id: SettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "profile", label: "Profile & Security", icon: User },
  { id: "workspace", label: "Workspace & Team", icon: Building2 },
  { id: "integrations", label: "Integrations", icon: Plug },
  { id: "billing", label: "Billing & Usage", icon: CreditCard },
];

function SettingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeWorkspaceId } = useWorkspace();

  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  const [profileName, setProfileName] = useState("");
  const [profileEmail, setProfileEmail] = useState("");
  const [integrations, setIntegrations] = useState<Record<string, IntegrationRecord>>({
    slack: { provider: "slack", enabled: false, webhookUrl: null },
    notion: { provider: "notion", enabled: false, webhookUrl: null },
    hubspot: { provider: "hubspot", enabled: false, webhookUrl: null },
  });
  const [plan, setPlan] = useState<"free" | "pro" | "team">("free");
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [calendarConnected, setCalendarConnected] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const wsQuery = activeWorkspaceId ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}` : "";
    const [meRes, intRes, billRes, invRes, usageRes] = await Promise.all([
      apiFetch("/auth/me"),
      apiFetch(`/api/integrations${wsQuery}`),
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
    if (intRes.ok) {
      const data = await intRes.json();
      if (Array.isArray(data?.integrations)) {
        const map: Record<string, IntegrationRecord> = {};
        for (const item of data.integrations as IntegrationRecord[]) {
          map[item.provider] = item;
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
  }, [activeWorkspaceId]);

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
            setActiveTab("integrations");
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
            setActiveTab("integrations");
            router.replace("/settings");
          }
        })
        .catch(() => {});
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAll();
  }, [router, searchParams, loadAll]);

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">Settings</h1>
        <p className="text-sm text-stone-500">
          Manage profile, workspace members, integrations, and billing
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-white border border-stone-200 shadow-2xs">
        {SETTINGS_TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex-1 min-w-35 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-orange-600 text-white shadow-xs"
                  : "text-stone-600 hover:text-stone-900 hover:bg-stone-50"
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? "text-white" : "text-stone-400"}`} />
              {label}
            </button>
          );
        })}
      </div>

      {statusMsg && (
        <div className="border border-emerald-200 bg-emerald-50 text-emerald-800 text-sm rounded-xl px-4 py-2.5 flex items-center justify-between gap-2">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="p-1 text-emerald-600 hover:text-emerald-900 rounded cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {activeTab === "profile" && (
        <ProfileSettingsTab
          key={`${profileName}\0${profileEmail}`}
          initialName={profileName}
          initialEmail={profileEmail}
          onStatus={setStatusMsg}
        />
      )}

      {activeTab === "workspace" && <WorkspaceSettingsTab onStatus={setStatusMsg} />}

      {activeTab === "integrations" && (
        <IntegrationsSettingsTab
          key={JSON.stringify(integrations)}
          activeWorkspaceId={activeWorkspaceId}
          integrations={integrations}
          setIntegrations={setIntegrations}
          calendarConnected={calendarConnected}
          setCalendarConnected={setCalendarConnected}
          onReload={loadAll}
          onStatus={setStatusMsg}
        />
      )}

      {activeTab === "billing" && (
        <BillingSettingsTab
          plan={plan}
          setPlan={setPlan}
          usage={usage}
          invoices={invoices}
          onReload={loadAll}
          onStatus={setStatusMsg}
        />
      )}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="min-h-screen bg-stone-50 text-stone-500 flex items-center justify-center text-sm">
            Loading settings...
          </div>
        }
      >
        <SettingsContent />
      </Suspense>
    </AppShell>
  );
}
