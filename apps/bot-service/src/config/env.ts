import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().default(4003),
  NATS_URL: z.string().default("nats://localhost:4222"),
  RECALL_API_KEY: z.string().default(""),
  RECALL_REGION: z.string().default("us-west-2"),
  RECALL_WEBHOOK_SECRET: z.string().default(""),
  INTERNAL_SERVICE_SECRET: z.string().default(""),
  TRANSCRIPTION_SERVICE_URL: z.string().default("http://localhost:5001"),
  AI_SERVICE_URL: z.string().default("http://localhost:5002"),
  BOT_DEFAULT_NAME: z.string().default("Motivecho Notetaker"),
});

export const env = EnvSchema.parse(process.env);
