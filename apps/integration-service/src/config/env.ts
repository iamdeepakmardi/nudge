export const env = {
  NATS_URL: process.env.NATS_URL ?? "nats://localhost:4222",
  DATABASE_URL: process.env.DATABASE_URL ?? "",
  SLACK_WEBHOOK_URL: process.env.SLACK_WEBHOOK_URL,
  NOTION_API_KEY: process.env.NOTION_API_KEY,
  NOTION_DATABASE_ID: process.env.NOTION_DATABASE_ID,
};
