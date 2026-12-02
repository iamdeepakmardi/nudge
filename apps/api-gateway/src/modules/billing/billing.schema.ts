import { z } from "zod";
import { PlanSchema } from "@nudge/types";

export const CheckoutSchema = z.object({
  plan: PlanSchema,
});

export type CheckoutInput = z.infer<typeof CheckoutSchema>;
