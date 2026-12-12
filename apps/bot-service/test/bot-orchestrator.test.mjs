import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import pino from "pino";
import { RecallAiBotProvider } from "../dist/providers/bot-provider.js";
import { BotOrchestrator } from "../dist/services/bot-orchestrator.js";
import { verifyRecallWebhookSignature } from "../dist/services/recall-webhook.js";

function createStubProvider() {
  const sessions = new Map();
  return {
    name: "recall",
    async joinMeeting(input) {
      const botId = `bot_${input.meetingId.slice(0, 8)}`;
      const session = {
        botId,
        meetingId: input.meetingId,
        meetingUrl: input.meetingUrl,
        status: "recording",
        provider: "recall",
      };
      sessions.set(botId, session);
      return session;
    },
    async leaveMeeting(botId, meetingId) {
      const existing = sessions.get(botId);
      const session = {
        botId,
        meetingId,
        meetingUrl: existing?.meetingUrl ?? "",
        status: "completed",
        provider: "recall",
      };
      sessions.set(botId, session);
      return session;
    },
    async getStatus(botId, meetingId) {
      return (
        sessions.get(botId) ?? {
          botId,
          meetingId,
          meetingUrl: "",
          status: "idle",
          provider: "recall",
        }
      );
    },
  };
}

test("BotOrchestrator joins and leaves with BotProvider", async () => {
  const state = new Map();
  const mockRepo = {
    async updateMeetingBotState(meetingId, data) {
      state.set(meetingId, { ...(state.get(meetingId) ?? {}), ...data });
    },
    async getMeetingBotState(meetingId) {
      return state.get(meetingId) ?? null;
    },
  };

  const published = [];
  const mockNats = {
    publish(subject, data) {
      published.push({ subject, data: JSON.parse(new TextDecoder().decode(data)) });
    },
  };

  const orchestrator = new BotOrchestrator(
    createStubProvider(),
    mockRepo,
    pino({ level: "silent" }),
    () => mockNats
  );

  const joined = await orchestrator.join({
    meetingId: "11111111-1111-4111-8111-111111111111",
    meetingUrl: "https://meet.google.com/abc-defg-hij",
    triggerPipeline: false,
  });

  assert.equal(joined.status, "recording");
  assert.equal(joined.provider, "recall");
  assert.equal(published[0].subject, "bot.status");

  const left = await orchestrator.leave("11111111-1111-4111-8111-111111111111");
  assert.equal(left.status, "completed");
});

test("BotOrchestrator does not invoke /transcribe/demo on join", async () => {
  const state = new Map();
  const mockRepo = {
    async updateMeetingBotState(meetingId, data) {
      state.set(meetingId, { ...(state.get(meetingId) ?? {}), ...data });
    },
    async getMeetingBotState(meetingId) {
      return state.get(meetingId) ?? null;
    },
  };

  const mockNats = { publish() {} };
  const calledUrls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calledUrls.push(String(url));
    return new Response(JSON.stringify({}), { status: 200 });
  };

  try {
    const orchestrator = new BotOrchestrator(
      createStubProvider(),
      mockRepo,
      pino({ level: "silent" }),
      () => mockNats
    );

    await orchestrator.join({
      meetingId: "22222222-2222-4222-8222-222222222222",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
    });

    await new Promise((r) => setTimeout(r, 30));
    assert.equal(calledUrls.some((u) => u.includes("/transcribe/demo")), false);
    assert.equal(calledUrls.some((u) => u.includes("/analyze")), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("verifyRecallWebhookSignature validates Svix/Standard Webhooks signatures", () => {
  const secretKey = crypto.randomBytes(32);
  const secret = `whsec_${secretKey.toString("base64")}`;
  const rawBody = JSON.stringify({ event: "bot.in_call_recording" });
  const id = "msg_123";
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = crypto.createHmac("sha256", secretKey).update(`${id}.${ts}.${rawBody}`).digest("base64");

  assert.equal(
    verifyRecallWebhookSignature(
      rawBody,
      { "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` },
      secret
    ),
    true
  );

  assert.equal(
    verifyRecallWebhookSignature(
      rawBody,
      { "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": "v1,invalid" },
      secret
    ),
    false
  );
});

test("BotOrchestrator.handleRecallWebhook updates state for Recall v1 bot payload", async () => {
  const state = new Map();
  const mockRepo = {
    async updateMeetingBotState(meetingId, data) {
      state.set(meetingId, { ...(state.get(meetingId) ?? {}), ...data });
    },
    async getMeetingBotState(meetingId) {
      return state.get(meetingId) ?? null;
    },
  };

  const published = [];
  const orchestrator = new BotOrchestrator(
    createStubProvider(),
    mockRepo,
    pino({ level: "silent" }),
    () => ({
      publish(subject, data) {
        published.push({ subject, data: JSON.parse(new TextDecoder().decode(data)) });
      },
    })
  );

  await orchestrator.handleRecallWebhook({
    event: "bot.in_call_recording",
    data: {
      bot: {
        id: "recall_bot_1",
        metadata: { meetingId: "33333333-3333-4333-8333-333333333333" },
      },
      data: { code: "in_call_recording" },
    },
  });

  assert.equal(state.get("33333333-3333-4333-8333-333333333333").botStatus, "recording");
  assert.equal(published[0].data.status, "recording");
});

test("RecallAiBotProvider.joinMeeting omits disallowed transcription_options", async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = null;
  let capturedUrl = "";
  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ id: "bot_123" }), { status: 201 });
  };

  try {
    const provider = new RecallAiBotProvider("test_key", "ap-northeast-1");
    const session = await provider.joinMeeting({
      meetingId: "44444444-4444-4444-8444-444444444444",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      botName: "Motivecho Notetaker",
      consentMessage: "Recording for notes.",
    });

    assert.equal(capturedUrl, "https://ap-northeast-1.recall.ai/api/v1/bot/");
    assert.equal("transcription_options" in capturedBody, false);
    assert.equal(capturedBody.meeting_url, "https://meet.google.com/abc-defg-hij");
    assert.deepEqual(capturedBody.chat, {
      on_bot_join: { send_to: "everyone", message: "Recording for notes." },
    });
    assert.equal(session.botId, "bot_123");
    assert.equal(session.status, "joining");

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          id: "bot_123",
          status_changes: [{ code: "done" }],
          recordings: [
            {
              media_shortcuts: {
                video_mixed: { data: { download_url: "https://example.com/v.mp4" } },
                participant_events: {
                  data: {
                    speaker_timeline_download_url: "https://example.com/tl.json",
                    participants_download_url: "https://example.com/p.json",
                  },
                },
              },
            },
          ],
        }),
        { status: 200 }
      );
    const status = await provider.getStatus("bot_123", "44444444-4444-4444-8444-444444444444");
    assert.equal(status.recordingUrl, "https://example.com/v.mp4");
    assert.equal(status.speakerTimelineUrl, "https://example.com/tl.json");
    assert.equal(status.participantsUrl, "https://example.com/p.json");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("BotOrchestrator triggers transcription-service when Recall webhook completes with recordingUrl", async () => {
  const state = new Map();
  const mockRepo = {
    async updateMeetingBotState(meetingId, data) {
      state.set(meetingId, { ...(state.get(meetingId) ?? {}), ...data });
    },
    async getMeetingBotState(meetingId) {
      return state.get(meetingId) ?? null;
    },
  };

  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify({ segmentsCount: 1 }), { status: 200 });
  };

  try {
    const orchestrator = new BotOrchestrator(
      createStubProvider(),
      mockRepo,
      pino({ level: "silent" }),
      () => ({ publish() {} })
    );

    await orchestrator.handleRecallWebhook({
      event: "bot.done",
      data: {
        bot: {
          id: "recall_bot_99",
          metadata: { meetingId: "55555555-5555-4555-8555-555555555555" },
        },
        data: { code: "done" },
        video_url: "https://example.com/recall/video.mp4",
      },
    });

    await new Promise((r) => setTimeout(r, 30));
    const txCall = calls.find((c) => c.url.endsWith("/transcribe/url"));
    assert.ok(txCall);
    assert.equal(txCall.body.meetingId, "55555555-5555-4555-8555-555555555555");
    assert.equal(txCall.body.recordingUrl, "https://example.com/recall/video.mp4");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
