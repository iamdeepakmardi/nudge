import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET ?? "test-secret-key-at-least-32-chars!!";
process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://user:pass@localhost:5432/test";
process.env.MICROSOFT_CLIENT_ID = "ms-client-id-123";
process.env.MICROSOFT_REDIRECT_URI = "http://localhost:3000/settings";

const {
  extractMicrosoftMeetingUrl,
  isExternalMicrosoftEvent,
  normalizeMicrosoftEvent,
} = await import("../dist/modules/calendar/calendar.microsoft.js");
const { signOAuthState, verifyOAuthState } = await import("../dist/core/crypto.js");
const { buildAuthUrl } = await import("../dist/modules/calendar/calendar.service.js");

test("signOAuthState and verifyOAuthState preserve calendar provider", () => {
  const state = signOAuthState({
    sub: "user-123",
    codeVerifier: "verifier-abc",
    provider: "microsoft",
  });
  const decoded = verifyOAuthState(state);
  assert.equal(decoded.sub, "user-123");
  assert.equal(decoded.codeVerifier, "verifier-abc");
  assert.equal(decoded.provider, "microsoft");
});

test("buildAuthUrl builds Microsoft OAuth2 PKCE URL when provider is microsoft", () => {
  const result = buildAuthUrl("user-123", "microsoft");
  const parsed = new URL(result.url);
  assert.equal(parsed.hostname, "login.microsoftonline.com");
  assert.ok(parsed.pathname.includes("/oauth2/v2.0/authorize"));
  assert.equal(parsed.searchParams.get("client_id"), "ms-client-id-123");
  assert.equal(parsed.searchParams.get("code_challenge_method"), "S256");
  assert.ok(parsed.searchParams.get("scope")?.includes("Calendars.Read"));
  const decoded = verifyOAuthState(result.state);
  assert.equal(decoded.provider, "microsoft");
});

test("extractMicrosoftMeetingUrl extracts Teams onlineMeeting, Zoom, and Meet links", () => {
  assert.equal(
    extractMicrosoftMeetingUrl({
      id: "ev-1",
      onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc" },
    }),
    "https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc"
  );

  assert.equal(
    extractMicrosoftMeetingUrl({
      id: "ev-2",
      location: { displayName: "https://us02web.zoom.us/j/123456789" },
    }),
    "https://us02web.zoom.us/j/123456789"
  );

  assert.equal(
    extractMicrosoftMeetingUrl({
      id: "ev-3",
      body: { content: "Join here: https://meet.google.com/abc-defg-hij please" },
    }),
    "https://meet.google.com/abc-defg-hij"
  );

  assert.equal(extractMicrosoftMeetingUrl({ id: "ev-4", subject: "Coffee chat" }), null);
});

test("normalizeMicrosoftEvent maps Graph event into unified CalendarEvent", () => {
  const normalized = normalizeMicrosoftEvent({
    id: "ms-1",
    subject: "Q4 Pipeline Review",
    onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/xyz" },
    start: { dateTime: "2026-12-15T10:00:00Z", timeZone: "UTC" },
  });
  assert.deepEqual(normalized, {
    id: "ms-1",
    summary: "Q4 Pipeline Review",
    meetingUrl: "https://teams.microsoft.com/l/meetup-join/xyz",
    start: { dateTime: "2026-12-15T10:00:00Z" },
    provider: "microsoft",
  });
});

test("isExternalMicrosoftEvent detects external attendee domains", () => {
  const internal = isExternalMicrosoftEvent(
    {
      id: "e1",
      organizer: { emailAddress: { address: "alice@acme.com" } },
      attendees: [{ emailAddress: { address: "bob@acme.com" } }],
    },
    "alice@acme.com"
  );
  assert.equal(internal, false);

  const external = isExternalMicrosoftEvent(
    {
      id: "e2",
      organizer: { emailAddress: { address: "alice@acme.com" } },
      attendees: [{ emailAddress: { address: "client@external.io" } }],
    },
    "alice@acme.com"
  );
  assert.equal(external, true);
});
