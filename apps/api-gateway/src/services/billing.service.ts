import { env } from "../lib/env.js";

export class BillingServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 502
  ) {
    super(message);
    this.name = "BillingServiceError";
  }
}

async function forwardJson(url: string, init?: RequestInit): Promise<unknown> {
  let resp: globalThis.Response;
  try {
    resp = await fetch(url, init);
  } catch {
    throw new BillingServiceError("Billing service unavailable", 502);
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const message = typeof (data as { error?: unknown }).error === "string"
      ? (data as { error: string }).error
      : "Billing service error";
    throw new BillingServiceError(message, resp.status);
  }

  return data;
}

export async function getUserBilling(userId: string): Promise<unknown> {
  return forwardJson(`${env.BILLING_SERVICE_URL}/billing/${encodeURIComponent(userId)}`);
}

export async function createCheckout(userId: string, plan: "free" | "pro" | "team"): Promise<unknown> {
  return forwardJson(`${env.BILLING_SERVICE_URL}/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, plan }),
  });
}

export async function createBillingPortal(userId: string): Promise<unknown> {
  return forwardJson(`${env.BILLING_SERVICE_URL}/portal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId }),
  });
}

export async function cancelUserSubscription(userId: string): Promise<unknown> {
  return forwardJson(`${env.BILLING_SERVICE_URL}/cancel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId }),
  });
}

export async function getUserInvoices(userId: string): Promise<unknown> {
  return forwardJson(`${env.BILLING_SERVICE_URL}/invoices/${encodeURIComponent(userId)}`);
}

export async function getUserUsage(userId: string): Promise<unknown> {
  return forwardJson(`${env.BILLING_SERVICE_URL}/usage/${encodeURIComponent(userId)}`);
}
