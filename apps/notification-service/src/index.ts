import { initObservability } from "@nudge/observability";
import { startNatsListener } from "./events/nats.listener.js";
import { createNotificationQueue } from "./queues/notification.queue.js";
import { dispatchDigest } from "./services/digest.service.js";
import type { DigestPayload } from "./types.js";

export { dispatchDigest };
export type { DigestPayload };

const obs = initObservability({ serviceName: "notification-service" });
const logger = obs.logger;

if (process.env.NODE_ENV !== "test") {
  const port = Number(process.env.PORT ?? 4005);
  obs.startObservabilityServer(port);
  const notificationQueue = createNotificationQueue(logger);
  logger.info("Notification Service started");
  void startNatsListener(notificationQueue, logger);
}
