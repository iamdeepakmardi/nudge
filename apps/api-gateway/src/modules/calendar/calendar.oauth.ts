import { prisma } from "@motivecho/db";
import { decryptToken, encryptToken } from "../../core/crypto.js";

const VIDEO_LINK_REGEX =
  /https:\/\/(?:meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}|(?:[a-z0-9-]+\.)?zoom\.us\/(?:j|my)\/[^\s<>"']+|teams\.microsoft\.com\/l\/meetup-join\/[^\s<>"']+|teams\.live\.com\/meet\/[^\s<>"']+)/i;

export interface GoogleCalendarApiEvent {
  id: string;
  summary?: string;
  hangoutLink?: string;
  location?: string;
  description?: string;
  attendees?: Array<{ email?: string; self?: boolean }>;
  organizer?: { email?: string; self?: boolean };
  conferenceData?: {
    entryPoints?: Array<{ entryPointType?: string; uri?: string }>;
  };
  start?: { dateTime?: string; date?: string };
}

export function isExternalCalendarEvent(event: GoogleCalendarApiEvent, userEmail: string): boolean {
  const userDomain = userEmail.split("@")[1]?.toLowerCase();
  if (!userDomain) return true;

  const participantEmails: string[] = [];
  for (const att of event.attendees ?? []) {
    if (!att.self && att.email) participantEmails.push(att.email);
  }
  if (event.organizer && !event.organizer.self && event.organizer.email) {
    participantEmails.push(event.organizer.email);
  }

  return participantEmails.some((email) => {
    const domain = email.split("@")[1]?.toLowerCase();
    return Boolean(domain) && domain !== userDomain;
  });
}

export async function fetchUpcomingGoogleCalendarEvents(
  googleToken: string,
  windowMinutes = 5
): Promise<GoogleCalendarApiEvent[]> {
  const now = Date.now();
  const timeMin = new Date(now - 60_000).toISOString();
  const timeMax = new Date(now + windowMinutes * 60_000).toISOString();
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&singleEvents=true&orderBy=startTime&maxResults=20`;

  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${googleToken}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!resp.ok) return [];

  const data = (await resp.json()) as { items?: GoogleCalendarApiEvent[] };
  return data.items ?? [];
}

export function getOAuthConfig() {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    redirectUri: process.env.GOOGLE_REDIRECT_URI ?? "http://localhost:3000/settings",
  };
}

export function extractMeetingUrl(event: GoogleCalendarApiEvent): string | null {
  if (event.hangoutLink) return event.hangoutLink;

  const videoEntry = event.conferenceData?.entryPoints?.find(
    (ep) => ep.entryPointType === "video" && Boolean(ep.uri)
  );
  if (videoEntry?.uri) return videoEntry.uri;

  for (const field of [event.location, event.description]) {
    if (!field) continue;
    const match = field.match(VIDEO_LINK_REGEX);
    if (match?.[0]) return match[0];
  }

  return null;
}

export async function exchangeCodeForToken(code: string, codeVerifier?: string) {
  const { clientId, clientSecret, redirectUri } = getOAuthConfig();
  if (!clientId) {
    return { ok: false as const, status: 501, error: "GOOGLE_CLIENT_ID not configured" };
  }

  const params = new URLSearchParams({
    client_id: clientId,
    code,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  if (clientSecret) params.set("client_secret", clientSecret);
  if (codeVerifier) params.set("code_verifier", codeVerifier);

  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
    signal: AbortSignal.timeout(10_000),
  });

  const data = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
  };

  if (!resp.ok || !data.access_token) {
    return {
      ok: false as const,
      status: resp.status || 400,
      error: data.error ?? "Token exchange failed",
    };
  }

  return { ok: true as const, data };
}

export async function upsertCalendarConnection(
  userId: string,
  tokens: { access_token?: string; refresh_token?: string; expires_in?: number }
) {
  const expiresAt = tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null;
  const encryptedAccess = encryptToken(tokens.access_token!);
  const encryptedRefresh = tokens.refresh_token ? encryptToken(tokens.refresh_token) : undefined;

  return prisma.calendarConnection.upsert({
    where: { userId_provider: { userId, provider: "google" } },
    create: {
      userId,
      provider: "google",
      accessToken: encryptedAccess,
      refreshToken: encryptedRefresh ?? null,
      expiresAt,
    },
    update: {
      accessToken: encryptedAccess,
      ...(encryptedRefresh ? { refreshToken: encryptedRefresh } : {}),
      expiresAt,
    },
  });
}

export async function getValidGoogleAccessToken(userId: string): Promise<string | null> {
  const conn = await prisma.calendarConnection.findUnique({
    where: { userId_provider: { userId, provider: "google" } },
  });
  if (!conn) return null;

  const isExpiringSoon =
    conn.expiresAt !== null && conn.expiresAt.getTime() <= Date.now() + 60_000;

  if (!isExpiringSoon) {
    return decryptToken(conn.accessToken);
  }

  if (!conn.refreshToken) {
    return null;
  }

  const { clientId, clientSecret } = getOAuthConfig();
  if (!clientId) return null;

  const params = new URLSearchParams({
    client_id: clientId,
    refresh_token: decryptToken(conn.refreshToken),
    grant_type: "refresh_token",
  });
  if (clientSecret) params.set("client_secret", clientSecret);

  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
    signal: AbortSignal.timeout(10_000),
  });

  if (!resp.ok) {
    return null;
  }

  const refreshed = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!refreshed.access_token) return null;

  await upsertCalendarConnection(userId, refreshed);
  return refreshed.access_token;
}
