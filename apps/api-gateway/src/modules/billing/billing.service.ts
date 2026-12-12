import { prisma } from "@motivecho/db";
import { env } from "../../core/env.js";
import { AppError } from "../../core/errors.js";

export interface UsageSummary {
  plan: string;
  meetingsUsed: number;
  meetingsLimit: number;
  minutesUsed: number;
  minutesLimit: number;
}

const DEFAULT_LIMITS = { meetingsLimit: 5, minutesLimit: 120 };

const PLAN_LIMITS: Record<string, { meetingsLimit: number; minutesLimit: number }> = {
  free: DEFAULT_LIMITS,
  pro: { meetingsLimit: 100, minutesLimit: 2000 },
  team: { meetingsLimit: 1000, minutesLimit: 10000 },
};

export class BillingServiceError extends AppError {
  constructor(message: string, statusCode: number = 502) {
    super(statusCode, message);
    this.name = "BillingServiceError";
  }
}

async function forwardJson(url: string, init?: RequestInit): Promise<unknown> {
  let resp: globalThis.Response;
  const headers = new Headers(init?.headers);
  if (env.INTERNAL_SERVICE_SECRET && !headers.has("x-service-token")) {
    headers.set("x-service-token", env.INTERNAL_SERVICE_SECRET);
  }
  try {
    resp = await fetch(url, {
      ...init,
      headers,
      signal: init?.signal ?? AbortSignal.timeout(10_000),
    });
  } catch {
    throw new BillingServiceError("Billing service unavailable", 502);
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const message =
      typeof (data as { error?: unknown }).error === "string"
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

export async function getUserUsage(userId: string): Promise<UsageSummary> {
  return forwardJson(
    `${env.BILLING_SERVICE_URL}/usage/${encodeURIComponent(userId)}`
  ) as Promise<UsageSummary>;
}

async function computeUsageFromDb(userId: string): Promise<UsageSummary> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { plan: true },
  });
  const plan = user?.plan ?? "free";
  const limits = PLAN_LIMITS[plan] ?? DEFAULT_LIMITS;

  const meetings = await prisma.meeting.findMany({
    where: { workspace: { ownerId: userId } },
    select: { startedAt: true, endedAt: true },
  });

  let totalSeconds = 0;
  for (const m of meetings) {
    if (m.startedAt) {
      const end = m.endedAt ?? m.startedAt;
      totalSeconds += Math.max(0, (end.getTime() - m.startedAt.getTime()) / 1000);
    }
  }

  return {
    plan,
    meetingsUsed: meetings.length,
    meetingsLimit: limits.meetingsLimit,
    minutesUsed: Math.floor((totalSeconds / 60) * 10) / 10,
    minutesLimit: limits.minutesLimit,
  };
}

export async function checkUserQuota(
  userId: string,
  opts: { requireMeetingSlot?: boolean } = {}
): Promise<{ allowed: boolean; usage: UsageSummary; reason?: string }> {
  let usage: UsageSummary;
  try {
    usage = await getUserUsage(userId);
  } catch (err) {
    if (err instanceof BillingServiceError && err.statusCode === 502) {
      usage = await computeUsageFromDb(userId);
    } else {
      throw err;
    }
  }

  if (opts.requireMeetingSlot && usage.meetingsUsed >= usage.meetingsLimit) {
    return {
      allowed: false,
      usage,
      reason: `Meeting limit reached (${usage.meetingsUsed}/${usage.meetingsLimit}) for your ${usage.plan} plan`,
    };
  }

  if (usage.minutesUsed >= usage.minutesLimit) {
    return {
      allowed: false,
      usage,
      reason: `Monthly minutes limit reached (${usage.minutesUsed}/${usage.minutesLimit}) for your ${usage.plan} plan`,
    };
  }

  return { allowed: true, usage };
}
