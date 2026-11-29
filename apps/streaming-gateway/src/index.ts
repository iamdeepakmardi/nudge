import { WebSocketServer, WebSocket } from "ws";
import { connect, StringCodec } from "nats";
import jwt from "jsonwebtoken";
import pino from "pino";
import { TranscriptSegmentSchema, type TranscriptSegment } from "@nudge/types";

const logger = pino({ name: "streaming-gateway" });
const PORT = Number(process.env.PORT ?? 4001);
const NATS_URL = process.env.NATS_URL ?? "nats://localhost:4222";
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error("Missing required environment variable: JWT_SECRET");
}

const MAX_BUFFERED_BYTES = 64 * 1024; // 64KB backpressure threshold
const rooms = new Map<string, Set<WebSocket>>();
const alive = new WeakMap<WebSocket, boolean>();

const wss = new WebSocketServer({ port: PORT });

wss.on("connection", (ws, req) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const meetingId = url.searchParams.get("meetingId");
  const token = url.searchParams.get("token");

  if (!meetingId || !token) {
    ws.close(1008, "Missing meetingId or token");
    return;
  }

  try {
    jwt.verify(token, JWT_SECRET);
  } catch {
    ws.close(1008, "Invalid or expired token");
    return;
  }

  alive.set(ws, true);
  ws.on("pong", () => alive.set(ws, true));

  if (!rooms.has(meetingId)) rooms.set(meetingId, new Set());
  rooms.get(meetingId)!.add(ws);
  logger.info({ meetingId, clients: rooms.get(meetingId)!.size }, "client connected");

  ws.on("close", () => {
    const room = rooms.get(meetingId);
    if (room) {
      room.delete(ws);
      if (room.size === 0) rooms.delete(meetingId);
    }
    logger.info({ meetingId }, "client disconnected");
  });
});

// 30s heartbeat to clean up dead/dropped connections
setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.get(ws)) {
      ws.terminate();
      continue;
    }
    alive.set(ws, false);
    ws.ping();
  }
}, 30_000);

function broadcastSegment(segment: TranscriptSegment) {
  const room = rooms.get(segment.meetingId);
  if (!room) return;

  const payload = JSON.stringify({ type: "transcript.chunk", payload: segment });

  for (const ws of room) {
    if (ws.readyState !== WebSocket.OPEN) continue;

    if (!segment.isFinal && ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      continue;
    }

    ws.send(payload);
  }
}

async function startNatsSubscriber() {
  try {
    const nc = await connect({ servers: NATS_URL });
    const sc = StringCodec();
    logger.info({ NATS_URL }, "connected to NATS");

    const sub = nc.subscribe("transcript.chunk");
    const aiSub = nc.subscribe("ai.complete");

    void (async () => {
      for await (const msg of aiSub) {
        try {
          const data = JSON.parse(sc.decode(msg.data)) as { meetingId?: string };
          if (!data.meetingId) continue;
          const room = rooms.get(data.meetingId);
          if (!room) continue;
          const payload = JSON.stringify({ type: "ai.complete", payload: { meetingId: data.meetingId } });
          for (const ws of room) {
            if (ws.readyState === WebSocket.OPEN) ws.send(payload);
          }
        } catch {
          // ignore malformed ai.complete events
        }
      }
    })();

    for await (const msg of sub) {
      const parsed = TranscriptSegmentSchema.safeParse(JSON.parse(sc.decode(msg.data)));
      if (parsed.success) {
        broadcastSegment(parsed.data);
      }
    }
  } catch (err) {
    logger.warn({ err }, "NATS not reachable yet — WebSocket server running without NATS");
  }
}

logger.info(`Streaming Gateway listening on ws://localhost:${PORT}`);
void startNatsSubscriber();
