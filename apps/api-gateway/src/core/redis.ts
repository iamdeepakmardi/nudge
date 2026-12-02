import { Redis } from "ioredis";
import type { Logger } from "pino";
import { env } from "./env.js";

let connection: Redis | null = null;
let redisReady = false;

export function isRedisReady(): boolean {
  return redisReady && connection !== null;
}

export function getRedisClient(): Redis | null {
  return redisReady && connection ? connection : null;
}

export async function initRedis(logger: Logger): Promise<Redis | null> {
  if (connection && redisReady) return connection;

  try {
    connection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    });

    connection.on("ready", () => {
      redisReady = true;
    });
    connection.on("error", (err) => {
      redisReady = false;
      logger.warn({ err: err.message }, "Redis connection warning in api-gateway");
    });

    await connection.connect();
    redisReady = true;
    return connection;
  } catch (err) {
    redisReady = false;
    logger.warn({ err }, "Redis not reachable — api-gateway Redis features disabled");
    return null;
  }
}

export function closeRedis(): void {
  connection?.disconnect();
  connection = null;
  redisReady = false;
}
