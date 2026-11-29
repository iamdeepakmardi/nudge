import assert from "node:assert/strict";
import test from "node:test";
import pino from "pino";
import { SimulatedBotProvider } from "../dist/providers/bot-provider.js";
import { BotOrchestrator } from "../dist/services/bot-orchestrator.js";

test("BotOrchestrator joins and leaves with SimulatedBotProvider", async () => {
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
    new SimulatedBotProvider(),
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
  assert.equal(joined.provider, "simulated");
  assert.equal(published[0].subject, "bot.status");

  const left = await orchestrator.leave("11111111-1111-4111-8111-111111111111");
  assert.equal(left.status, "completed");
});
