import { Router, type Router as ExpressRouter } from "express";
import crypto from "node:crypto";
import { prisma } from "@nudge/db";
import { env } from "../lib/env.js";
import { signOAuthState, verifyOAuthState } from "../lib/crypto.js";
import { authMiddleware } from "../middleware/auth.js";
import {
  type GoogleCalendarApiEvent,
  exchangeCodeForToken,
  extractMeetingUrl,
  getOAuthConfig,
  getValidGoogleAccessToken,
  upsertCalendarConnection,
} from "./calendar/oauth.js";

const router: ExpressRouter = Router();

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

// GET /api/calendar/status
router.get("/status", authMiddleware, async (req, res) => {
  const conn = await prisma.calendarConnection.findUnique({
    where: { userId: req.user!.sub },
    select: { provider: true, expiresAt: true },
  });
  res.json({ connected: Boolean(conn), expiresAt: conn?.expiresAt ?? null });
});

router.delete("/connection", authMiddleware, async (req, res) => {
  await prisma.calendarConnection.deleteMany({
    where: { userId: req.user!.sub },
  });
  res.json({ connected: false });
});

// GET /api/calendar/events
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
