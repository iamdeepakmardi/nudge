import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";

const { BotOrchestrator } = await import("../dist/services/bot-orchestrator.js");
const { mapRecallWebhookStatus } = await import("../dist/services/recall-webhook.js");

test("BotOrchestrator.triggerTranscription marks meeting failed when fetch throws", async () => {
  const updates = [];
  const repo = {
    getMeetingBotState: async () => ({
      id: "m-net-err",
      botId: "bot-1",
      botStatus: "recording",
      status: "recording",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      recordingUrl: null,
    }),
    updateMeetingBotState: async (_id, data) => {
      updates.push(data);
    },
  };
  const provider = {
    joinMeeting: async () => ({}),
    leaveMeeting: async () => ({}),
    getStatus: async () => ({}),
  };

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("ECONNREFUSED");
  };

  try {
    const orchestrator = new BotOrchestrator(
      provider,
      repo,
      {
        info: () => {},
        warn: () => {},
      },
      () => null
    );
    await orchestrator.handleRecallWebhook({
      event: "bot.call_ended",
      data: {
        bot: { id: "bot-1", metadata: { meetingId: "m-net-err" } },
        data: { code: "call_ended" },
        video_url: "https://recall.example/video.mp4",
      },
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(updates.some((u) => u.status === "failed"), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("BotOrchestrator.leave does not overwrite terminal completed/failed state", async () => {
  let updated = false;
  const repo = {
    getMeetingBotState: async () => ({
      id: "m-done",
      botId: "bot-2",
      botStatus: "completed",
      status: "completed",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      recordingUrl: null,
    }),
    updateMeetingBotState: async () => {
      updated = true;
    },
  };
  const provider = {
    joinMeeting: async () => ({}),
    leaveMeeting: async () => {
      throw new Error("should not call provider.leaveMeeting on terminal bot");
    },
    getStatus: async () => ({}),
  };

  const orchestrator = new BotOrchestrator(
    provider,
    repo,
    { info: () => {}, warn: () => {} },
    () => null
  );
  const res = await orchestrator.leave("m-done");
  assert.equal(res.status, "completed");
  assert.equal(updated, false);
});

test("mapRecallWebhookStatus returns undefined on unknown event codes instead of regressing to in_call", () => {
  const status = mapRecallWebhookStatus({
    event: "recording.done",
    data: { data: { code: "recording_done_unknown" } },
  });
  assert.equal(status, undefined);
});

test("BotOrchestrator.join preserves processing status instead of regressing to scheduled", async () => {
  let savedUpdate = null;
  const repo = {
    getMeetingBotState: async () => ({
      id: "m-proc",
      botId: null,
      botStatus: "idle",
      status: "processing",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      recordingUrl: null,
    }),
    updateMeetingBotState: async (_meetingId, data) => {
      savedUpdate = data;
    },
  };
  const provider = {
    joinMeeting: async () => ({
      botId: "bot-99",
      meetingId: "m-proc",
      status: "joining",
      joinedAt: new Date().toISOString(),
    }),
    leaveMeeting: async () => ({}),
    getStatus: async () => ({
      botId: "bot-99",
      meetingId: "m-proc",
      status: "completed",
    }),
  };

  const orchestrator = new BotOrchestrator(
    provider,
    repo,
    { info: () => {}, warn: () => {} },
    () => null
  );
  await orchestrator.join({
    meetingId: "m-proc",
    meetingUrl: "https://meet.google.com/abc-defg-hij",
  });
  orchestrator.clearAllTimers?.();
  assert.equal(savedUpdate?.status, "processing");
  assert.equal(savedUpdate?.botId, "bot-99");
});
