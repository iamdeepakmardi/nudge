import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { connect, StringCodec } from "nats";
import jwt from "jsonwebtoken";
import client from "prom-client";
import { resolveMeetingAccess } from "@motivecho/db";
import { initObservability } from "@motivecho/observability";
import { TranscriptSegmentSchema, type TranscriptSegment } from "@motivecho/types";

const obs = initObservability({ serviceName: "streaming-gateway" });
const logger = obs.logger;
const activeConnectionsGauge = new client.Gauge({
  name: "websocket_connections_active",
  help: "Number of active authenticated WebSocket connections",
  registers: [obs.registry],
});
const PORT = Number(process.env.PORT ?? 4001);
const NATS_URL = process.env.NATS_URL ?? "nats://localhost:4222";
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error("Missing required environment variable: JWT_SECRET");
}

const MAX_BUFFERED_BYTES = 64 * 1024; // 64KB backpressure threshold
const NATS_MIN_RECONNECT_MS = 1_000;
const NATS_MAX_RECONNECT_MS = 30_000;

const rooms = new Map<string, Set<WebSocket>>();
const alive = new WeakMap<WebSocket, boolean>();

const server = http.createServer((req, res) => {
  void obs
    .handleNodeHttpObservability(req, res, () => ({ rooms: rooms.size }))
    .then((handled) => {
      if (!handled) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Not found" }));
      }
    });
});

const wss = new WebSocketServer({ server, maxPayload: 1024 * 1024 });

wss.on("connection", async (ws, req) => {
  alive.set(ws, true);
  ws.on("pong", () => alive.set(ws, true));
  ws.on("error", (err) => {
    logger.warn({ err }, "websocket client error");
  });

  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const meetingId = url.searchParams.get("meetingId");
  const authHeader = req.headers.authorization;
  const headerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const token = headerToken ?? url.searchParams.get("token");

  if (!meetingId || !token) {
    ws.close(1008, "Missing meetingId or token");
    return;
  }

  let userId: string;
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { sub?: string };
    if (!decoded.sub) {
      ws.close(1008, "Invalid token subject");
      return;
    }
    userId = decoded.sub;
  } catch {
    ws.close(1008, "Invalid or expired token");
    return;
  }

  try {
    const access = await resolveMeetingAccess(userId, meetingId, "viewer");
    if (!access) {
      ws.close(1008, "Forbidden or meeting not found");
      return;
    }
  } catch (err) {
    logger.error({ err, meetingId, userId }, "failed to verify meeting ownership");
    ws.close(1011, "Internal authorization error");
    return;
  }

  if (ws.readyState !== WebSocket.OPEN) {
    return;
  }

  if (!rooms.has(meetingId)) rooms.set(meetingId, new Set());
  rooms.get(meetingId)!.add(ws);
  activeConnectionsGauge.inc();
  logger.info({ meetingId, userId, clients: rooms.get(meetingId)!.size }, "client connected");

  ws.on("close", () => {
    activeConnectionsGauge.dec();
    const room = rooms.get(meetingId);
    if (room) {
      room.delete(ws);
      if (room.size === 0) rooms.delete(meetingId);
    }
    logger.info({ meetingId }, "client disconnected");
  });
});

// 30s heartbeat to clean up dead/dropped connections
const heartbeatInterval = setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.get(ws)) {
      ws.terminate();
      continue;
    }
    alive.set(ws, false);
    ws.ping();
  }
}, 30_000);
heartbeatInterval.unref();

function broadcastSegment(segment: TranscriptSegment) {
  const room = rooms.get(segment.meetingId);
  if (!room) return;

  const payload = JSON.stringify({ type: "transcript.chunk", payload: segment });

  for (const ws of room) {
    if (ws.readyState !== WebSocket.OPEN) continue;

    if (!segment.isFinal && ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      continue;
    }
    if (ws.bufferedAmount > 4 * 1024 * 1024) {
      continue;
    }

    try {
      ws.send(payload);
    } catch {
      // ignore send errors on closing sockets
    }
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startNatsSubscriber() {
  let backoffMs = NATS_MIN_RECONNECT_MS;

  while (true) {
    let nc: Awaited<ReturnType<typeof connect>> | null = null;
    try {
      nc = await connect({ servers: NATS_URL, maxReconnectAttempts: -1 });
      const sc = StringCodec();
      backoffMs = NATS_MIN_RECONNECT_MS;
      logger.info({ NATS_URL }, "connected to NATS");

      const sub = nc.subscribe("transcript.chunk");
      const aiSub = nc.subscribe("ai.complete");
      const botSub = nc.subscribe("bot.status");
      const aiFailedSub = nc.subscribe("ai.failed");

      const forwardRoomEvent = (
        subscription: AsyncIterable<{ data: Uint8Array }>,
        eventType: string
      ) => {
        void (async () => {
          for await (const msg of subscription) {
            try {
              const data = JSON.parse(sc.decode(msg.data)) as { meetingId?: string };
              if (!data.meetingId) continue;
              const room = rooms.get(data.meetingId);
              if (!room) continue;
              const payload = JSON.stringify({ type: eventType, payload: data });
              for (const ws of room) {
                if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount <= 4 * 1024 * 1024) {
                  try {
                    ws.send(payload);
                  } catch {
                    // ignore send errors on closing sockets
                  }
                }
              }
            } catch {
              // ignore malformed events
            }
          }
        })();
      };

      forwardRoomEvent(aiSub, "ai.complete");
      forwardRoomEvent(botSub, "bot.status");
      forwardRoomEvent(aiFailedSub, "ai.failed");

      for await (const msg of sub) {
        try {
          const parsed = TranscriptSegmentSchema.safeParse(JSON.parse(sc.decode(msg.data)));
          if (parsed.success) {
            broadcastSegment(parsed.data);
          }
        } catch {
          // ignore malformed transcript.chunk events
        }
      }

      logger.warn("NATS subscription ended, reconnecting...");
    } catch (err) {
      logger.warn({ err, retryInMs: backoffMs }, "NATS not reachable — retrying");
    } finally {
      if (nc) {
        await nc.close().catch(() => {});
      }
    }

    await sleep(backoffMs);
    backoffMs = Math.min(backoffMs * 2, NATS_MAX_RECONNECT_MS);
  }
}

if (process.env.NODE_ENV !== "test") {
  server.listen(PORT, () => {
    logger.info(`Streaming Gateway listening on ws://localhost:${PORT} (metrics at /metrics)`);
    void startNatsSubscriber();
  });
}

export { server, wss, rooms, broadcastSegment };
