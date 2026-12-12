"use client";

import { useState } from "react";
import { Spinner } from "@/components/ui/ui";
import { useCancelSubscription, useCheckoutPlan } from "../hooks/use-settings";
import { ApiError, isSafeRedirectUrl } from "@/lib/api/client";
import { billingApi } from "../api";
import { InvoiceItem, UsageInfo } from "../types";

interface BillingTabProps {
  plan: "free" | "pro" | "team";
  usage: UsageInfo | null;
  invoices: InvoiceItem[];
  onStatus: (msg: string) => void;
}

export function BillingSettingsTab({
  plan,
  usage,
  invoices,
  onStatus,
}: BillingTabProps) {
  const checkoutMutation = useCheckoutPlan();
  const cancelMutation = useCancelSubscription();
  const [switchingPlan, setSwitchingPlan] = useState<"free" | "pro" | "team" | null>(null);
  const [openingPortal, setOpeningPortal] = useState(false);

  const cancelling = cancelMutation.isPending;

  async function changePlan(nextPlan: "free" | "pro" | "team") {
    setSwitchingPlan(nextPlan);
    try {
      const data = await checkoutMutation.mutateAsync(nextPlan);
      if (data.checkoutUrl) {
        if (!isSafeRedirectUrl(data.checkoutUrl)) {
          onStatus("Invalid checkout redirect URL.");
          return;
        }
        window.location.assign(data.checkoutUrl);
        return;
      }
      onStatus(`Switched to ${nextPlan} plan.`);
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to switch plan.");
    } finally {
      setSwitchingPlan(null);
    }
  }

  async function openBillingPortal() {
    setOpeningPortal(true);
    try {
      const data = await billingApi.portal();
      if (data.portalUrl) {
        if (!isSafeRedirectUrl(data.portalUrl)) {
          onStatus("Invalid billing portal redirect URL.");
          return;
        }
        window.location.assign(data.portalUrl);
      } else {
        onStatus(`Billing portal active in ${data.mode ?? "local"} mode (Plan: ${data.plan ?? plan}).`);
      }
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to open billing portal.");
    } finally {
      setOpeningPortal(false);
    }
  }

  async function cancelSubscription() {
    try {
      await cancelMutation.mutateAsync();
      onStatus("Subscription cancelled and reverted to free plan.");
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to cancel subscription.");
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
            disabled={openingPortal}
            className="inline-flex items-center gap-1.5 text-xs font-medium bg-white hover:bg-stone-50 disabled:opacity-50 border border-stone-200 text-stone-700 px-3 py-1.5 rounded-lg cursor-pointer"
          >
            {openingPortal && <Spinner className="h-3 w-3" />}
            {openingPortal ? "Opening..." : "Billing Portal"}
          </button>
          {plan !== "free" && (
            <button
              onClick={() => void cancelSubscription()}
              disabled={cancelling}
              className="inline-flex items-center gap-1.5 text-xs font-medium bg-red-50 hover:bg-red-100 disabled:opacity-50 border border-red-200 text-red-700 px-3 py-1.5 rounded-lg cursor-pointer"
            >
              {cancelling && <Spinner className="h-3 w-3" />}
              {cancelling ? "Cancelling..." : "Cancel Plan"}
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
            disabled={switchingPlan !== null}
            className={`p-3.5 rounded-xl border text-left transition-colors disabled:opacity-60 cursor-pointer ${
              plan === tier
                ? "border-orange-500 bg-orange-50/70 ring-1 ring-orange-500/30"
                : "border-stone-200 bg-white hover:border-orange-300"
            }`}
          >
            <p className="font-semibold capitalize text-sm text-stone-900 flex items-center gap-1.5">
              {switchingPlan === tier && <Spinner className="h-3.5 w-3.5 text-orange-600" />}
              {switchingPlan === tier ? "Switching..." : tier}
            </p>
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
                <span className="text-stone-500 flex items-center gap-2">
                  <span>
                    ${(inv.amountCents / 100).toFixed(2)} {inv.currency} ·{" "}
                    <span className="text-emerald-700 font-medium capitalize">{inv.status}</span>
                  </span>
                  {inv.invoiceUrl && (
                    <a
                      href={inv.invoiceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-orange-600 hover:underline font-medium"
                    >
                      Receipt
                    </a>
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
