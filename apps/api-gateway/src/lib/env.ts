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
  TRANSCRIPTION_SERVICE_URL: process.env.TRANSCRIPTION_SERVICE_URL ?? "http://localhost:5001",
  AI_SERVICE_URL: process.env.AI_SERVICE_URL ?? "http://localhost:5002",
  BILLING_SERVICE_URL: process.env.BILLING_SERVICE_URL ?? "http://localhost:4002",
};
