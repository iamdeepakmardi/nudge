import { z } from "zod";

export const ExchangeCodeSchema = z.object({
  code: z.string().min(1, "Missing authorization code or state"),
  state: z.string().min(1, "Missing authorization code or state"),
  codeVerifier: z.string().optional(),
});

export type ExchangeCodeInput = z.infer<typeof ExchangeCodeSchema>;
