import crypto from "node:crypto";
import { prisma } from "@motivecho/db";
import type { CalendarProvider } from "@motivecho/types";
import { signOAuthState, verifyOAuthState } from "../../core/crypto.js";
import { AppError } from "../../core/errors.js";
import {
  exchangeMicrosoftCodeForToken,
  fetchUpcomingMicrosoftCalendarEvents,
  getMicrosoftOAuthConfig,
  getValidMicrosoftAccessToken,
  normalizeMicrosoftEvent,
  upsertMicrosoftCalendarConnection,
} from "./calendar.microsoft.js";
import {
  type GoogleCalendarApiEvent,
  exchangeCodeForToken,
  extractMeetingUrl,
  getOAuthConfig,
  getValidGoogleAccessToken,
  upsertCalendarConnection,
} from "./calendar.oauth.js";

export function buildAuthUrl(userId: string, provider: CalendarProvider = "google") {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  const state = signOAuthState({ sub: userId, codeVerifier, provider });

  if (provider === "microsoft") {
    const { clientId, tenantId, redirectUri } = getMicrosoftOAuthConfig();
    if (!clientId) {
      throw new AppError(501, "MICROSOFT_CLIENT_ID not configured");
    }

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "offline_access Calendars.Read",
      response_mode: "query",
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      state,
    });

    return {
      url: `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize?${params.toString()}`,
      codeVerifier,
      state,
      provider,
    };
  }

  const { clientId, redirectUri } = getOAuthConfig();
  if (!clientId) {
    throw new AppError(501, "GOOGLE_CLIENT_ID not configured");
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/calendar.readonly",
    access_type: "offline",
    prompt: "consent",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state,
  });

  return {
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    codeVerifier,
    state,
    provider,
  };
}

async function exchangeProviderToken(
  provider: CalendarProvider,
  userId: string,
  code: string,
  codeVerifier?: string
) {
  if (provider === "microsoft") {
    const result = await exchangeMicrosoftCodeForToken(code, codeVerifier);
    if (!result.ok) {
      throw new AppError(result.status, result.error);
    }
    const conn = await upsertMicrosoftCalendarConnection(userId, result.data);
    return { connected: true, provider, expiresAt: conn.expiresAt };
  }

  const result = await exchangeCodeForToken(code, codeVerifier);
  if (!result.ok) {
    throw new AppError(result.status, result.error);
  }
  const conn = await upsertCalendarConnection(userId, result.data);
  return { connected: true, provider, expiresAt: conn.expiresAt };
}

export async function handleOAuthCallback(params: {
  code: string;
  state: string;
  queryCodeVerifier?: string;
}) {
  if (!params.code || !params.state) {
    throw new AppError(400, "Missing authorization code or state");
  }

  let verifiedState;
  try {
    verifiedState = verifyOAuthState(params.state);
  } catch {
    throw new AppError(400, "Invalid or expired OAuth state");
  }

  const provider = verifiedState.provider ?? "google";
  const codeVerifier = verifiedState.codeVerifier ?? params.queryCodeVerifier;
  return exchangeProviderToken(provider, verifiedState.sub, params.code, codeVerifier);
}

export async function exchangeOAuthCode(
  userId: string,
  params: {
    code?: string | undefined;
    codeVerifier?: string | undefined;
    state?: string | undefined;
    provider?: CalendarProvider | undefined;
  }
) {
  if (!params.code || !params.state) {
    throw new AppError(400, "Missing authorization code or state");
  }

  let verifiedState;
  try {
    verifiedState = verifyOAuthState(params.state);
  } catch {
    throw new AppError(400, "Invalid or expired OAuth state");
  }

  if (verifiedState.sub !== userId) {
    throw new AppError(403, "OAuth state does not match authenticated user");
  }

  const provider = params.provider ?? verifiedState.provider ?? "google";
  return exchangeProviderToken(
    provider,
    userId,
    params.code,
    params.codeVerifier ?? verifiedState.codeVerifier
  );
}

export async function getCalendarStatus(userId: string) {
  const connections = await prisma.calendarConnection.findMany({
    where: { userId },
    select: { provider: true, expiresAt: true },
  });

  const googleConn = connections.find((c) => c.provider === "google");
  const microsoftConn = connections.find((c) => c.provider === "microsoft");

  return {
    connected: connections.length > 0,
    expiresAt: googleConn?.expiresAt ?? microsoftConn?.expiresAt ?? null,
    providers: {
      google: { connected: Boolean(googleConn), expiresAt: googleConn?.expiresAt ?? null },
      microsoft: { connected: Boolean(microsoftConn), expiresAt: microsoftConn?.expiresAt ?? null },
    },
  };
}

export async function disconnectCalendar(userId: string, provider?: CalendarProvider) {
  await prisma.calendarConnection.deleteMany({
    where: provider ? { userId, provider } : { userId },
  });
  return getCalendarStatus(userId);
}

export async function listUpcomingCalendarEvents(userId: string) {
  const [googleToken, microsoftToken] = await Promise.all([
    getValidGoogleAccessToken(userId),
    getValidMicrosoftAccessToken(userId),
  ]);

  if (!googleToken && !microsoftToken) {
    throw new AppError(400, "No calendar connected or token expired");
  }

  type UnifiedEvent = {
    id: string;
    summary?: string | undefined;
    meetingUrl: string;
    start?: { dateTime?: string; date?: string } | undefined;
    provider: CalendarProvider;
  };

  const tasks: Array<Promise<UnifiedEvent[]>> = [];

  if (googleToken) {
    tasks.push(
      (async () => {
        const now = new Date().toISOString();
        const resp = await fetch(
          `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(now)}&singleEvents=true&orderBy=startTime&maxResults=20`,
          {
            headers: { Authorization: `Bearer ${googleToken}` },
            signal: AbortSignal.timeout(10_000),
          }
        );
        if (!resp.ok) return [];
        const data = (await resp.json()) as { items?: GoogleCalendarApiEvent[] };
        return (data.items ?? [])
          .map((ev) => {
            const meetingUrl = extractMeetingUrl(ev);
            if (!meetingUrl) return null;
            return {
              id: ev.id,
              summary: ev.summary,
              meetingUrl,
              start: ev.start,
              provider: "google" as const,
            };
          })
          .filter((ev): ev is NonNullable<typeof ev> => ev !== null);
      })()
    );
  }

  if (microsoftToken) {
    tasks.push(
      (async () => {
        const msEvents = await fetchUpcomingMicrosoftCalendarEvents(microsoftToken);
        return msEvents
          .map(normalizeMicrosoftEvent)
          .filter((ev): ev is NonNullable<typeof ev> => ev !== null);
      })()
    );
  }

  const results = await Promise.allSettled(tasks);
  const merged = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  merged.sort((a, b) => {
    const tA = new Date(a.start?.dateTime ?? a.start?.date ?? 0).getTime();
    const tB = new Date(b.start?.dateTime ?? b.start?.date ?? 0).getTime();
    return tA - tB;
  });

  return { events: merged };
}
