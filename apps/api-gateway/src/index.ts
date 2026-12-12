import { ensureFullTextIndexes } from "@motivecho/db";
import { initObservability } from "@motivecho/observability";
import { createApp } from "./core/app.js";
import { env } from "./core/env.js";
import { closeNats, initNats } from "./core/nats.js";
import { closeRedis } from "./core/redis.js";
import {
  closeMeetingQueue,
  getAnalysisQueue,
  initMeetingQueue,
  initQueueMetrics,
} from "./modules/meetings/meeting.queue.js";

const obs = initObservability({ serviceName: "api-gateway" });
const logger = obs.logger;
initQueueMetrics(obs.registry);

const { app, mountBullBoard } = createApp(obs);

const server = app.listen(env.PORT, () => {
  logger.info(`API Gateway listening on http://localhost:${env.PORT}`);
  void initNats(logger);
  void initMeetingQueue(logger).then(() => {
    const queue = getAnalysisQueue();
    if (queue && mountBullBoard(queue)) {
      logger.info("Bull Board mounted at /admin/queues");
    }
  });
  void ensureFullTextIndexes().catch((err) => logger.warn({ err }, "GIN index init skipped"));
});

async function shutdown() {
  await closeNats();
  await closeMeetingQueue();
  closeRedis();
  server.close();
}

process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
