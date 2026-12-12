import crypto from "node:crypto";
import { prisma } from "@motivecho/db";
import { signOAuthState, verifyOAuthState } from "../../core/crypto.js";
import { AppError } from "../../core/errors.js";
import {
  type GoogleCalendarApiEvent,
  exchangeCodeForToken,
  extractMeetingUrl,
  getOAuthConfig,
  getValidGoogleAccessToken,
  upsertCalendarConnection,
} from "./calendar.oauth.js";

export function buildAuthUrl(userId: string) {
  const { clientId, redirectUri } = getOAuthConfig();
  if (!clientId) {
    throw new AppError(501, "GOOGLE_CLIENT_ID not configured");
  }

  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  const state = signOAuthState({ sub: userId, codeVerifier });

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
  };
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

  const codeVerifier = verifiedState.codeVerifier ?? params.queryCodeVerifier;
  const result = await exchangeCodeForToken(params.code, codeVerifier);
  if (!result.ok) {
    throw new AppError(result.status, result.error);
  }

  const conn = await upsertCalendarConnection(verifiedState.sub, result.data);
  return { connected: true, expiresAt: conn.expiresAt };
}

export async function exchangeOAuthCode(
  userId: string,
  params: { code?: string | undefined; codeVerifier?: string | undefined; state?: string | undefined }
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

  const result = await exchangeCodeForToken(
    params.code,
    params.codeVerifier ?? verifiedState.codeVerifier
  );
  if (!result.ok) {
    throw new AppError(result.status, result.error);
  }

  const conn = await upsertCalendarConnection(userId, result.data);
  return { connected: true, expiresAt: conn.expiresAt };
}

export async function getCalendarStatus(userId: string) {
  const conn = await prisma.calendarConnection.findUnique({
    where: { userId },
    select: { provider: true, expiresAt: true },
  });
  return { connected: Boolean(conn), expiresAt: conn?.expiresAt ?? null };
}

export async function disconnectCalendar(userId: string) {
  await prisma.calendarConnection.deleteMany({
    where: { userId },
  });
  return { connected: false };
}

export async function listUpcomingCalendarEvents(userId: string) {
  const googleToken = await getValidGoogleAccessToken(userId);
  if (!googleToken) {
    throw new AppError(400, "Google Calendar not connected or token expired");
  }

  const now = new Date().toISOString();
  const resp = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(now)}&singleEvents=true&orderBy=startTime&maxResults=20`,
    {
      headers: { Authorization: `Bearer ${googleToken}` },
      signal: AbortSignal.timeout(10_000),
    }
  );

  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      throw new AppError(400, "Google Calendar authorization expired. Please reconnect.");
    }
    throw new AppError(502, "Failed to fetch Google Calendar events");
  }

  const data = (await resp.json()) as { items?: GoogleCalendarApiEvent[] };

  const events = (data.items ?? [])
    .map((ev) => {
      const meetingUrl = extractMeetingUrl(ev);
      if (!meetingUrl) return null;
      return {
        id: ev.id,
        summary: ev.summary,
        meetingUrl,
        start: ev.start,
      };
    })
    .filter((ev): ev is NonNullable<typeof ev> => ev !== null);

  return { events };
}
