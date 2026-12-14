import { z } from "zod";
import { CalendarProviderSchema } from "@motivecho/types";

export const ExchangeCodeSchema = z.object({
  code: z.string().min(1, "Missing authorization code or state"),
  state: z.string().min(1, "Missing authorization code or state"),
  codeVerifier: z.string().optional(),
  provider: CalendarProviderSchema.optional(),
});

export type ExchangeCodeInput = z.infer<typeof ExchangeCodeSchema>;
