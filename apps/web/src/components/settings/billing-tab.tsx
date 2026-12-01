"use client";

import { apiFetch } from "@/lib/api";
import { InvoiceItem, UsageInfo } from "./types";

interface BillingTabProps {
  plan: "free" | "pro" | "team";
  setPlan: (plan: "free" | "pro" | "team") => void;
  usage: UsageInfo | null;
  invoices: InvoiceItem[];
  onReload: () => Promise<void>;
  onStatus: (msg: string) => void;
}

export function BillingSettingsTab({
  plan,
  setPlan,
  usage,
  invoices,
  onReload,
  onStatus,
}: BillingTabProps) {
  async function changePlan(nextPlan: "free" | "pro" | "team") {
    const res = await apiFetch("/api/billing/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan: nextPlan }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
        return;
      }
      setPlan(data.plan ?? nextPlan);
      onStatus(`Switched to ${nextPlan} plan.`);
      await onReload();
    }
  }

  async function openBillingPortal() {
    const res = await apiFetch("/api/billing/portal", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (data.portalUrl) {
      window.location.assign(data.portalUrl);
    } else {
      onStatus(`Billing portal active in ${data.mode ?? "local"} mode (Plan: ${data.plan ?? plan}).`);
    }
  }

  async function cancelSubscription() {
    const res = await apiFetch("/api/billing/cancel", { method: "POST" });
    if (res.ok) {
      onStatus("Subscription cancelled and reverted to free plan.");
      await onReload();
    }
  }

  return (
    <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-stone-900">Billing &amp; Usage</h2>
          <p className="text-xs text-stone-500">
            Current plan: <span className="text-orange-700 capitalize font-semibold">{plan}</span>
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void openBillingPortal()}
            className="text-xs font-medium bg-white hover:bg-stone-50 border border-stone-200 text-stone-700 px-3 py-1.5 rounded-lg cursor-pointer"
          >
            Billing Portal
          </button>
          {plan !== "free" && (
            <button
              onClick={() => void cancelSubscription()}
              className="text-xs font-medium bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 px-3 py-1.5 rounded-lg cursor-pointer"
            >
              Cancel Plan
            </button>
          )}
        </div>
      </div>

      {usage && (
        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80">
            <div className="flex justify-between mb-1.5">
              <span className="text-stone-600 font-medium">Meetings</span>
              <span className="font-mono text-stone-900">
                {usage.meetingsUsed} / {usage.meetingsLimit}
              </span>
            </div>
            <div className="h-2 bg-stone-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-orange-600 rounded-full"
                style={{
                  width: `${Math.min(100, (usage.meetingsUsed / Math.max(1, usage.meetingsLimit)) * 100)}%`,
                }}
              />
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80">
            <div className="flex justify-between mb-1.5">
              <span className="text-stone-600 font-medium">Minutes Transcribed</span>
              <span className="font-mono text-stone-900">
                {usage.minutesUsed} / {usage.minutesLimit}
              </span>
            </div>
            <div className="h-2 bg-stone-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full"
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
            className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
              plan === tier
                ? "border-orange-500 bg-orange-50/70 ring-1 ring-orange-500/30"
                : "border-stone-200 bg-white hover:border-orange-300"
            }`}
          >
            <p className="font-semibold capitalize text-sm text-stone-900">{tier}</p>
            <p className="text-xs text-stone-500 mt-1">
              {tier === "free" ? "$0/mo" : tier === "pro" ? "$19/mo" : "$49/mo"}
            </p>
          </button>
        ))}
      </div>

      {invoices.length > 0 && (
        <div className="pt-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500 mb-2">
            Recent Invoices
          </h3>
          <div className="space-y-1.5 text-xs">
            {invoices.map((inv) => (
              <div
                key={inv.id}
                className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200/80"
              >
                <span className="font-medium text-stone-800">
                  {inv.description ?? "Subscription"}
                </span>
                <span className="text-stone-500">
                  ${(inv.amountCents / 100).toFixed(2)} {inv.currency} ·{" "}
                  <span className="text-emerald-700 font-medium capitalize">{inv.status}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
