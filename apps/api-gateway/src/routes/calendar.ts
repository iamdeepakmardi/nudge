import { Router, type Router as ExpressRouter } from "express";
import crypto from "node:crypto";
import { env } from "../lib/env.js";
import { authMiddleware } from "../middleware/auth.js";

const router: ExpressRouter = Router();

// GET /api/calendar/auth-url — generates Google OAuth2 + PKCE authorization URL
router.get("/auth-url", authMiddleware, (_req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI ?? "http://localhost:3000/settings";
  if (!clientId) {
    res.status(501).json({ error: "GOOGLE_CLIENT_ID not configured" });
    return;
  }

  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/calendar.readonly",
    access_type: "offline",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });

  res.json({
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    codeVerifier,
  });
});

async function exchangeCodeForToken(code: string, codeVerifier?: string) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? "";
  const redirectUri = process.env.GOOGLE_REDIRECT_URI ?? "http://localhost:3000/settings";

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
    return { ok: false as const, status: resp.status || 400, error: data.error ?? "Token exchange failed" };
  }

  return { ok: true as const, data };
}

// GET /api/calendar/callback — OAuth2 redirect callback
router.get("/callback", async (req, res) => {
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const codeVerifier = typeof req.query.code_verifier === "string" ? req.query.code_verifier : undefined;

  if (!code) {
    res.status(400).json({ error: "Missing authorization code" });
    return;
  }

  const result = await exchangeCodeForToken(code, codeVerifier);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  if (req.headers.accept?.includes("application/json")) {
    res.json(result.data);
    return;
  }

  const redirect = new URL("/settings", env.CORS_ORIGIN);
  redirect.searchParams.set("calendar_token", result.data.access_token!);
  res.redirect(redirect.toString());
});

// POST /api/calendar/exchange — SPA PKCE token exchange
router.post("/exchange", authMiddleware, async (req, res) => {
  const { code, codeVerifier } = (req.body ?? {}) as { code?: string; codeVerifier?: string };
  if (!code) {
    res.status(400).json({ error: "Missing authorization code" });
    return;
  }

  const result = await exchangeCodeForToken(code, codeVerifier);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json(result.data);
});

// GET /api/calendar/events — fetches upcoming meetings with video links
router.get("/events", authMiddleware, async (req, res) => {
  const googleToken = req.headers["x-google-token"];
  if (typeof googleToken !== "string" || !googleToken) {
    res.status(400).json({ error: "Missing x-google-token header" });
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

  const data = (await resp.json()) as {
    items?: Array<{ id: string; summary?: string; hangoutLink?: string; start?: { dateTime?: string } }>;
  };

  const events = (data.items ?? []).filter((e) => Boolean(e.hangoutLink));
  res.json({ events });
});

export default router;
