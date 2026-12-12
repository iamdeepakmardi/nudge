import { z } from "zod";
import { PlanSchema } from "@motivecho/types";

export const CheckoutSchema = z.object({
  plan: PlanSchema,
});

export type CheckoutInput = z.infer<typeof CheckoutSchema>;
