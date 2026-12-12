import rateLimit, { MemoryStore, type Options, type Store } from "express-rate-limit";
import { RedisStore, type RedisReply } from "rate-limit-redis";
import { getRedisClient } from "../redis.js";

function createResilientRateLimitStore(): Store {
  const fallback = new MemoryStore();
  let redisStore: RedisStore | null = null;
  let storedOptions: Options | null = null;

  const getRedisStore = (): RedisStore | null => {
    const redis = getRedisClient();
    if (!redis) return null;
    if (!redisStore) {
      redisStore = new RedisStore({
        sendCommand: (command: string, ...args: string[]) =>
          redis.call(command, ...args) as Promise<RedisReply>,
      });
      if (storedOptions) {
        redisStore.init(storedOptions);
      }
    }
    return redisStore;
  };

  return {
    init(options) {
      storedOptions = options;
      fallback.init(options);
    },
    async increment(key) {
      const store = getRedisStore();
      if (store) {
        try {
          return await store.increment(key);
        } catch {
          // Fall back to in-memory store when Redis is unavailable
        }
      }
      return fallback.increment(key);
    },
    async decrement(key) {
      const store = getRedisStore();
      if (store) {
        try {
          return await store.decrement(key);
        } catch {
          // Fall back to in-memory store
        }
      }
      return fallback.decrement(key);
    },
    async resetKey(key) {
      const store = getRedisStore();
      if (store) {
        try {
          return await store.resetKey(key);
        } catch {
          // Fall back to in-memory store
        }
      }
      return fallback.resetKey(key);
    },
  };
}

export function createRateLimitMiddleware() {
  return rateLimit({
    windowMs: 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    store: createResilientRateLimitStore(),
  });
}

export function createAuthRateLimitMiddleware() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many authentication attempts, please try again later" },
    store: createResilientRateLimitStore(),
  });
}
