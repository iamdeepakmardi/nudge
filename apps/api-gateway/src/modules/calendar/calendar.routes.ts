import { Router, type Router as ExpressRouter } from "express";
import { env } from "../../core/env.js";
import { authMiddleware } from "../../core/middleware/auth.js";
import { validateBody } from "../../core/middleware/validate.js";
import { ExchangeCodeSchema, type ExchangeCodeInput } from "./calendar.schema.js";
import * as calendarService from "./calendar.service.js";

const router: ExpressRouter = Router();

router.get("/auth-url", authMiddleware, (req, res) => {
  res.json(calendarService.buildAuthUrl(req.user!.sub));
});

router.get("/callback", async (req, res) => {
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const queryCodeVerifier =
    typeof req.query.code_verifier === "string" ? req.query.code_verifier : undefined;

  const result = await calendarService.handleOAuthCallback({
    code,
    state,
    ...(queryCodeVerifier ? { queryCodeVerifier } : {}),
  });

  if (req.headers.accept?.includes("application/json")) {
    res.json(result);
    return;
  }

  const redirect = new URL("/settings", env.CORS_ORIGIN);
  redirect.searchParams.set("calendar", "connected");
  res.redirect(redirect.toString());
});

router.post("/exchange", authMiddleware, validateBody(ExchangeCodeSchema), async (req, res) => {
  const result = await calendarService.exchangeOAuthCode(
    req.user!.sub,
    req.body as ExchangeCodeInput
  );
  res.json(result);
});

router.get("/status", authMiddleware, async (req, res) => {
  res.json(await calendarService.getCalendarStatus(req.user!.sub));
});

router.delete("/connection", authMiddleware, async (req, res) => {
  res.json(await calendarService.disconnectCalendar(req.user!.sub));
});

router.get("/events", authMiddleware, async (req, res) => {
  res.json(await calendarService.listUpcomingCalendarEvents(req.user!.sub));
});

export default router;
