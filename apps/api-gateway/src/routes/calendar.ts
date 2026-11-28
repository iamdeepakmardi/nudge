import { Router, type Router as ExpressRouter } from "express";
import crypto from "node:crypto";
import { authMiddleware } from "../middleware/auth.js";

const router: ExpressRouter = Router();

router.use(authMiddleware);

// GET /api/calendar/auth-url — generates Google OAuth2 + PKCE authorization URL
router.get("/auth-url", (_req, res) => {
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

// GET /api/calendar/events — fetches upcoming meetings with video links
router.get("/events", async (req, res) => {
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
