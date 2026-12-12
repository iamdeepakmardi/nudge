function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const env = {
  PORT: Number(process.env.PORT ?? 4000),
  JWT_SECRET: requireEnv("JWT_SECRET"),
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? "http://localhost:3000",
  NATS_URL: process.env.NATS_URL ?? "nats://localhost:4222",
  REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379",
  TRANSCRIPTION_SERVICE_URL: process.env.TRANSCRIPTION_SERVICE_URL ?? "http://localhost:5001",
  AI_SERVICE_URL: process.env.AI_SERVICE_URL ?? "http://localhost:5002",
  BILLING_SERVICE_URL: process.env.BILLING_SERVICE_URL ?? "http://localhost:4002",
  BOT_SERVICE_URL: process.env.BOT_SERVICE_URL ?? "http://localhost:4003",
  AWS_ENDPOINT_URL: process.env.AWS_ENDPOINT_URL ?? "http://localhost:4566",
  AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID ?? "test",
  AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY ?? "test",
  AWS_DEFAULT_REGION: process.env.AWS_DEFAULT_REGION ?? "us-east-1",
  S3_RECORDINGS_BUCKET: process.env.S3_RECORDINGS_BUCKET ?? "motivecho-recordings",
  ADMIN_EMAILS: process.env.ADMIN_EMAILS ?? "",
  INTERNAL_SERVICE_SECRET: process.env.INTERNAL_SERVICE_SECRET ?? "",
};
