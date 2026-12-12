import { initObservability } from "@motivecho/observability";
import { sendPasswordResetEmail } from "./channels/email.js";
import { startNatsListener } from "./events/nats.listener.js";
import { createNotificationQueue } from "./queues/notification.queue.js";
import { dispatchDigest } from "./services/digest.service.js";
import type { DigestPayload, PasswordResetPayload } from "./types.js";

export { dispatchDigest, sendPasswordResetEmail };
export type { DigestPayload, PasswordResetPayload };

const obs = initObservability({ serviceName: "notification-service" });
const logger = obs.logger;

if (process.env.NODE_ENV !== "test") {
  const port = Number(process.env.PORT ?? 4005);
  obs.startObservabilityServer(port);
  const notificationQueue = createNotificationQueue(logger);
  logger.info("Notification Service started");
  void startNatsListener(notificationQueue, logger);
}
