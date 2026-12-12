export const env = {
  REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379",
  NATS_URL: process.env.NATS_URL ?? "nats://localhost:4222",
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM ?? "Motivecho <noreply@motivecho.ai>",
  SLACK_WEBHOOK_URL: process.env.SLACK_WEBHOOK_URL,
  APP_URL: process.env.APP_URL ?? "http://localhost:3000",
};
