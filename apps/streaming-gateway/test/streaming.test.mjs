import test from "node:test";
import assert from "node:assert/strict";
import { WebSocket } from "ws";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET ?? "test-secret";

const { server, rooms, broadcastSegment } = await import("../dist/index.js");

test("streaming-gateway /health returns 200 ok", async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.service, "streaming-gateway");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("broadcastSegment sends final segments and drops non-final segments under backpressure", () => {
  const sent = [];
  const mockWs = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 128 * 1024, // > 64KB threshold
    send(msg) {
      sent.push(JSON.parse(msg));
    },
  };

  rooms.set("m-bp", new Set([mockWs]));
  try {
    // Non-final segment should be dropped due to backpressure
    broadcastSegment({
      id: "seg-1",
      meetingId: "m-bp",
      speaker: "Alex",
      text: "partial",
      startTimeMs: 0,
      endTimeMs: 500,
      confidence: 0.9,
      isFinal: false,
    });
    assert.equal(sent.length, 0);

    // Final segment must still be delivered
    broadcastSegment({
      id: "seg-2",
      meetingId: "m-bp",
      speaker: "Alex",
      text: "final sentence",
      startTimeMs: 0,
      endTimeMs: 1000,
      confidence: 0.98,
      isFinal: true,
    });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].type, "transcript.chunk");
    assert.equal(sent[0].payload.text, "final sentence");
  } finally {
    rooms.delete("m-bp");
  }
});
