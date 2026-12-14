import { prisma } from "@motivecho/db";
import { decryptToken, encryptToken } from "../../core/crypto.js";

const VIDEO_LINK_REGEX =
  /https:\/\/(?:meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}|(?:[a-z0-9-]+\.)?zoom\.us\/(?:j|my)\/[^\s<>"']+|teams\.microsoft\.com\/l\/meetup-join\/[^\s<>"']+|teams\.live\.com\/meet\/[^\s<>"']+)/i;

export interface MicrosoftCalendarApiEvent {
  id: string;
  subject?: string;
  onlineMeeting?: { joinUrl?: string | null } | null;
  onlineMeetingUrl?: string | null;
  location?: { displayName?: string } | null;
  body?: { content?: string } | null;
  attendees?: Array<{ emailAddress?: { address?: string } }>;
  organizer?: { emailAddress?: { address?: string } } | null;
  start?: { dateTime?: string; timeZone?: string };
}

export function getMicrosoftOAuthConfig() {
  return {
    clientId: process.env.MICROSOFT_CLIENT_ID,
    clientSecret: process.env.MICROSOFT_CLIENT_SECRET ?? "",
    tenantId: process.env.MICROSOFT_TENANT_ID ?? "common",
    redirectUri: process.env.MICROSOFT_REDIRECT_URI ?? "http://localhost:3000/settings",
  };
}

export function extractMicrosoftMeetingUrl(event: MicrosoftCalendarApiEvent): string | null {
  if (event.onlineMeeting?.joinUrl) return event.onlineMeeting.joinUrl;
  if (event.onlineMeetingUrl) return event.onlineMeetingUrl;

  for (const field of [event.location?.displayName, event.body?.content]) {
    if (!field) continue;
    const match = field.match(VIDEO_LINK_REGEX);
    if (match?.[0]) return match[0];
  }
  return null;
}

export function normalizeMicrosoftEvent(event: MicrosoftCalendarApiEvent) {
  const meetingUrl = extractMicrosoftMeetingUrl(event);
  if (!meetingUrl) return null;
  return {
    id: event.id,
    summary: event.subject ?? "Outlook Meeting",
    meetingUrl,
    start: event.start?.dateTime ? { dateTime: event.start.dateTime } : undefined,
    provider: "microsoft" as const,
  };
}

export function isExternalMicrosoftEvent(event: MicrosoftCalendarApiEvent, userEmail: string): boolean {
  const userDomain = userEmail.split("@")[1]?.toLowerCase();
  if (!userDomain) return true;

  const participantEmails: string[] = [];
  for (const att of event.attendees ?? []) {
    const addr = att.emailAddress?.address;
    if (addr && addr.toLowerCase() !== userEmail.toLowerCase()) {
      participantEmails.push(addr);
    }
  }
  const orgAddr = event.organizer?.emailAddress?.address;
  if (orgAddr && orgAddr.toLowerCase() !== userEmail.toLowerCase()) {
    participantEmails.push(orgAddr);
  }

  return participantEmails.some((email) => {
    const domain = email.split("@")[1]?.toLowerCase();
    return Boolean(domain) && domain !== userDomain;
  });
}

export async function exchangeMicrosoftCodeForToken(code: string, codeVerifier?: string) {
  const { clientId, clientSecret, tenantId, redirectUri } = getMicrosoftOAuthConfig();
  if (!clientId) {
    return { ok: false as const, status: 501, error: "MICROSOFT_CLIENT_ID not configured" };
  }

  const params = new URLSearchParams({
    client_id: clientId,
    code,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
    scope: "offline_access Calendars.Read",
  });
  if (clientSecret) params.set("client_secret", clientSecret);
  if (codeVerifier) params.set("code_verifier", codeVerifier);

  const resp = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
    signal: AbortSignal.timeout(10_000),
  });

  const data = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!resp.ok || !data.access_token) {
    return {
      ok: false as const,
      status: resp.status || 400,
      error: data.error_description ?? data.error ?? "Microsoft token exchange failed",
    };
  }

  return { ok: true as const, data };
}

export async function upsertMicrosoftCalendarConnection(
  userId: string,
  tokens: { access_token?: string; refresh_token?: string; expires_in?: number }
) {
  const expiresAt = tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null;
  const encryptedAccess = encryptToken(tokens.access_token!);
  const encryptedRefresh = tokens.refresh_token ? encryptToken(tokens.refresh_token) : undefined;

  return prisma.calendarConnection.upsert({
    where: { userId_provider: { userId, provider: "microsoft" } },
    create: {
      userId,
      provider: "microsoft",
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

export async function getValidMicrosoftAccessToken(userId: string): Promise<string | null> {
  const conn = await prisma.calendarConnection.findUnique({
    where: { userId_provider: { userId, provider: "microsoft" } },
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

  const { clientId, clientSecret, tenantId } = getMicrosoftOAuthConfig();
  if (!clientId) return null;

  const params = new URLSearchParams({
    client_id: clientId,
    refresh_token: decryptToken(conn.refreshToken),
    grant_type: "refresh_token",
    scope: "offline_access Calendars.Read",
  });
  if (clientSecret) params.set("client_secret", clientSecret);

  const resp = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
    signal: AbortSignal.timeout(10_000),
  });

  if (!resp.ok) return null;

  const refreshed = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!refreshed.access_token) return null;

  await upsertMicrosoftCalendarConnection(userId, refreshed);
  return refreshed.access_token;
}

export async function fetchUpcomingMicrosoftCalendarEvents(
  msToken: string,
  windowMinutes = 24 * 60 * 7
): Promise<MicrosoftCalendarApiEvent[]> {
  const now = Date.now();
  const startDateTime = new Date(now - 60_000).toISOString();
  const endDateTime = new Date(now + windowMinutes * 60_000).toISOString();
  const url = `https://graph.microsoft.com/v1.0/me/calendarview?startDateTime=${encodeURIComponent(startDateTime)}&endDateTime=${encodeURIComponent(endDateTime)}&$top=20&$orderby=start/dateTime`;

  const resp = await fetch(url, {
    headers: {
      Authorization: `Bearer ${msToken}`,
      Prefer: 'outlook.timezone="UTC"',
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!resp.ok) return [];

  const data = (await resp.json()) as { value?: MicrosoftCalendarApiEvent[] };
  return data.value ?? [];
}
