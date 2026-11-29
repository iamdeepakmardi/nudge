import { Router, type Router as ExpressRouter } from "express";
import crypto from "node:crypto";
import { prisma } from "@nudge/db";
import { env } from "../lib/env.js";
import {
  decryptToken,
  encryptToken,
  signOAuthState,
  verifyOAuthState,
} from "../lib/crypto.js";
import { authMiddleware } from "../middleware/auth.js";

const router: ExpressRouter = Router();

const VIDEO_LINK_REGEX =
  /https:\/\/(?:meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}|(?:[a-z0-9-]+\.)?zoom\.us\/(?:j|my)\/[^\s<>"']+|teams\.microsoft\.com\/l\/meetup-join\/[^\s<>"']+|teams\.live\.com\/meet\/[^\s<>"']+)/i;

interface GoogleCalendarApiEvent {
  id: string;
  summary?: string;
  hangoutLink?: string;
  location?: string;
  description?: string;
  conferenceData?: {
    entryPoints?: Array<{ entryPointType?: string; uri?: string }>;
  };
  start?: { dateTime?: string; date?: string };
}

function getOAuthConfig() {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    redirectUri: process.env.GOOGLE_REDIRECT_URI ?? "http://localhost:3000/settings",
  };
}

function extractMeetingUrl(event: GoogleCalendarApiEvent): string | null {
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

async function exchangeCodeForToken(code: string, codeVerifier?: string) {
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

async function upsertCalendarConnection(
  userId: string,
  tokens: { access_token?: string; refresh_token?: string; expires_in?: number }
) {
  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + tokens.expires_in * 1000)
    : null;
  const encryptedAccess = encryptToken(tokens.access_token!);
  const encryptedRefresh = tokens.refresh_token
    ? encryptToken(tokens.refresh_token)
    : undefined;

  return prisma.calendarConnection.upsert({
    where: { userId },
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

async function getValidGoogleAccessToken(userId: string): Promise<string | null> {
  const conn = await prisma.calendarConnection.findUnique({ where: { userId } });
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

// GET /api/calendar/auth-url — generates Google OAuth2 + PKCE + CSRF state URL
router.get("/auth-url", authMiddleware, (req, res) => {
  const { clientId, redirectUri } = getOAuthConfig();
  if (!clientId) {
    res.status(501).json({ error: "GOOGLE_CLIENT_ID not configured" });
    return;
  }

  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  const state = signOAuthState({ sub: req.user!.sub, codeVerifier });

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

  res.json({
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    codeVerifier,
    state,
  });
});

// GET /api/calendar/callback — OAuth2 redirect callback with CSRF state verification
router.get("/callback", async (req, res) => {
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";

  if (!code || !state) {
    res.status(400).json({ error: "Missing authorization code or state" });
    return;
  }

  let verifiedState;
  try {
    verifiedState = verifyOAuthState(state);
  } catch {
    res.status(400).json({ error: "Invalid or expired OAuth state" });
    return;
  }

  const codeVerifier =
    verifiedState.codeVerifier ??
    (typeof req.query.code_verifier === "string" ? req.query.code_verifier : undefined);

  const result = await exchangeCodeForToken(code, codeVerifier);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  const conn = await upsertCalendarConnection(verifiedState.sub, result.data);

  if (req.headers.accept?.includes("application/json")) {
    res.json({ connected: true, expiresAt: conn.expiresAt });
    return;
  }

  const redirect = new URL("/settings", env.CORS_ORIGIN);
  redirect.searchParams.set("calendar", "connected");
  res.redirect(redirect.toString());
});

// POST /api/calendar/exchange — SPA PKCE token exchange with CSRF state verification
router.post("/exchange", authMiddleware, async (req, res) => {
  const { code, codeVerifier, state } = (req.body ?? {}) as {
    code?: string;
    codeVerifier?: string;
    state?: string;
  };
  if (!code || !state) {
    res.status(400).json({ error: "Missing authorization code or state" });
    return;
  }

  let verifiedState;
  try {
    verifiedState = verifyOAuthState(state);
  } catch {
    res.status(400).json({ error: "Invalid or expired OAuth state" });
    return;
  }

  if (verifiedState.sub !== req.user!.sub) {
    res.status(403).json({ error: "OAuth state does not match authenticated user" });
    return;
  }

  const result = await exchangeCodeForToken(code, codeVerifier ?? verifiedState.codeVerifier);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  const conn = await upsertCalendarConnection(req.user!.sub, result.data);
  res.json({ connected: true, expiresAt: conn.expiresAt });
});

// GET /api/calendar/status — returns whether user has a persisted Calendar connection
router.get("/status", authMiddleware, async (req, res) => {
  const conn = await prisma.calendarConnection.findUnique({
    where: { userId: req.user!.sub },
    select: { provider: true, expiresAt: true },
  });
  res.json({ connected: Boolean(conn), expiresAt: conn?.expiresAt ?? null });
});

// DELETE /api/calendar/connection — disconnects Google Calendar and deletes stored tokens
router.delete("/connection", authMiddleware, async (req, res) => {
  await prisma.calendarConnection.deleteMany({
    where: { userId: req.user!.sub },
  });
  res.json({ connected: false });
});

// GET /api/calendar/events — fetches upcoming meetings with Meet, Zoom, or Teams links
router.get("/events", authMiddleware, async (req, res) => {
  const googleToken = await getValidGoogleAccessToken(req.user!.sub);
  if (!googleToken) {
    res.status(401).json({ error: "Google Calendar not connected or token expired" });
    return;
  }

  const now = new Date().toISOString();
  const resp = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(now)}&singleEvents=true&orderBy=startTime&maxResults=20`,
    { headers: { Authorization: `Bearer ${googleToken}` } }
  );

  if (!resp.ok) {
    res.status(resp.status).json({ error: "Failed to fetch Google Calendar events" });
    return;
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

  res.json({ events });
});

export default router;
