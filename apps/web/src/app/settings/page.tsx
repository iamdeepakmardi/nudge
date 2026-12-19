"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { useWorkspace } from "@/features/workspaces/context";
import { BillingSettingsTab } from "@/features/settings/components/billing-tab";
import { IntegrationsSettingsTab } from "@/features/settings/components/integrations-tab";
import { ProfileSettingsTab } from "@/features/settings/components/profile-tab";
import { IntegrationRecord, SettingsTab } from "@/features/settings/types";
import { WorkspaceSettingsTab } from "@/features/settings/components/workspace-tab";
import { queryKeys } from "@/lib/query-keys";
import { useCurrentUser } from "@/features/auth/hooks/use-auth";
import {
  useBilling,
  useBillingInvoices,
  useBillingUsage,
  useCalendarStatus,
  useIntegrations,
} from "@/features/settings/hooks/use-settings";
import { ApiError } from "@/lib/api/client";
import { calendarApi } from "@/features/settings/api";
import { Building2, CreditCard, Plug, User, X } from "lucide-react";
import { Skeleton, Spinner } from "@/components/ui/ui";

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

const DEFAULT_INTEGRATIONS: Record<string, IntegrationRecord> = {
  slack: { provider: "slack", enabled: false, webhookUrl: null },
  notion: { provider: "notion", enabled: false, webhookUrl: null },
  hubspot: { provider: "hubspot", enabled: false, webhookUrl: null },
};

function SettingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { activeWorkspaceId, loading: workspacesLoading } = useWorkspace();

  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    searchParams.get("calendar") === "connected" ? "integrations" : "profile"
  );
  const [statusMsg, setStatusMsg] = useState<{ type: "success" | "error"; text: string } | null>(
    () =>
      searchParams.get("calendar") === "connected"
        ? { type: "success", text: "Google Calendar connected." }
        : null
  );
  const [exchangingCalendar, setExchangingCalendar] = useState(() => Boolean(searchParams.get("code")));

  const setStatus = (msg: string) => {
    const isErr = /fail|error|could not|invalid|must be|do not match|not found|denied/i.test(msg);
    setStatusMsg({ type: isErr ? "error" : "success", text: msg });
  };

  const meQuery = useCurrentUser(activeTab === "profile");
  const integrationsQuery = useIntegrations(activeWorkspaceId, activeTab === "integrations");
  const billingQuery = useBilling(activeTab === "billing");
  const invoicesQuery = useBillingInvoices(activeTab === "billing");
  const usageQuery = useBillingUsage(activeTab === "billing");
  const calendarStatusQuery = useCalendarStatus(
    activeTab === "integrations" && !searchParams.get("code")
  );

  const profileName = meQuery.data?.user?.name ?? "";
  const profileEmail = meQuery.data?.user?.email ?? "";

  const integrations: Record<string, IntegrationRecord> = { ...DEFAULT_INTEGRATIONS };
  if (Array.isArray(integrationsQuery.data?.integrations)) {
    for (const item of integrationsQuery.data.integrations) {
      integrations[item.provider] = item;
    }
  }

  const plan = billingQuery.data?.plan ?? "free";
  const usage = usageQuery.data?.plan ? usageQuery.data : null;
  const invoices = Array.isArray(invoicesQuery.data?.invoices)
    ? invoicesQuery.data.invoices
    : [];
  const calendarConnected = calendarStatusQuery.data?.connected ?? false;

  const exchangedCodeRef = useRef<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem("motivecho_token");
    if (!token) return;

    const code = searchParams.get("code");
    const urlState = searchParams.get("state");
    const calendarParam = searchParams.get("calendar");

    if (code) {
      if (exchangedCodeRef.current === code) return;
      exchangedCodeRef.current = code;

      const codeVerifier = sessionStorage.getItem("motivecho_pkce_verifier") ?? undefined;
      const storedState = sessionStorage.getItem("motivecho_oauth_state") ?? undefined;
      if (storedState && urlState && storedState !== urlState) {
        queueMicrotask(() => {
          setStatusMsg({ type: "error", text: "OAuth state mismatch. Please try connecting again." });
        });
        sessionStorage.removeItem("motivecho_pkce_verifier");
        sessionStorage.removeItem("motivecho_oauth_state");
        router.replace("/settings");
        return;
      }
      const state = urlState ?? storedState;

      calendarApi
        .exchange({ code, codeVerifier, state })
        .then((data) => {
          if (data?.connected) {
            const label =
              data.provider === "microsoft"
                ? "Microsoft Outlook Calendar"
                : "Google Calendar";
            void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.status });
            setStatusMsg({ type: "success", text: `${label} connected.` });
            setActiveTab("integrations");
          }
        })
        .catch((err) => {
          setStatusMsg({
            type: "error",
            text: err instanceof ApiError ? err.message : "Failed to connect calendar.",
          });
        })
        .finally(() => {
          setExchangingCalendar(false);
          sessionStorage.removeItem("motivecho_pkce_verifier");
          sessionStorage.removeItem("motivecho_oauth_state");
          router.replace("/settings");
        });
    } else if (calendarParam === "connected") {
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.status });
      router.replace("/settings");
    }
  }, [router, searchParams, queryClient]);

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

      {exchangingCalendar && (
        <div className="border border-orange-200 bg-orange-50 text-orange-800 text-sm rounded-xl px-4 py-2.5 flex items-center gap-2">
          <Spinner className="h-4 w-4 text-orange-600" />
          <span>Connecting Google Calendar...</span>
        </div>
      )}

      {statusMsg && (
        <div
          role={statusMsg.type === "error" ? "alert" : "status"}
          className={`border text-sm rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 animate-in fade-in duration-150 ${
            statusMsg.type === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          <span>{statusMsg.text}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className={`p-1 rounded cursor-pointer ${
              statusMsg.type === "error"
                ? "text-red-600 hover:text-red-900"
                : "text-emerald-600 hover:text-emerald-900"
            }`}
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {(meQuery.isError ||
        integrationsQuery.isError ||
        calendarStatusQuery.isError ||
        billingQuery.isError ||
        usageQuery.isError ||
        invoicesQuery.isError) && (
        <div className="border border-red-200 bg-red-50 text-red-700 rounded-xl px-4 py-3 text-sm">
          Some settings failed to load. Please refresh the page to retry.
        </div>
      )}

      {activeTab === "profile" &&
        (meQuery.isLoading ? (
          <div className="space-y-6">
            <Skeleton className="h-40 w-full rounded-2xl" />
            <Skeleton className="h-40 w-full rounded-2xl" />
          </div>
        ) : (
          <ProfileSettingsTab
            key={`${profileName}\0${profileEmail}`}
            initialName={profileName}
            initialEmail={profileEmail}
            onStatus={setStatus}
          />
        ))}

      {activeTab === "workspace" &&
        (workspacesLoading ? (
          <div className="space-y-6">
            <Skeleton className="h-48 w-full rounded-2xl" />
            <Skeleton className="h-56 w-full rounded-2xl" />
          </div>
        ) : (
          <WorkspaceSettingsTab onStatus={setStatus} />
        ))}

      {activeTab === "integrations" &&
        (integrationsQuery.isLoading || calendarStatusQuery.isLoading ? (
          <div className="space-y-6">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-36 w-full rounded-2xl" />
            <Skeleton className="h-44 w-full rounded-2xl" />
          </div>
        ) : (
          <IntegrationsSettingsTab
            key={activeWorkspaceId ?? "default"}
            activeWorkspaceId={activeWorkspaceId}
            integrations={integrations}
            calendarConnected={calendarConnected}
            calendarProviders={calendarStatusQuery.data?.providers}
            onStatus={setStatus}
          />
        ))}

      {activeTab === "billing" &&
        (billingQuery.isLoading || usageQuery.isLoading ? (
          <Skeleton className="h-72 w-full rounded-2xl" />
        ) : (
          <BillingSettingsTab
            plan={plan}
            usage={usage}
            invoices={invoices}
            onStatus={setStatus}
          />
        ))}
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
