import { z } from "zod";

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const TimeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "timeOfDay must be in HH:MM 24-hour format");

const TimezoneSchema = z
  .string()
  .min(1, "Timezone is required")
  .refine(isValidTimeZone, "Invalid IANA timezone");

const DaysOfWeekSchema = z
  .array(z.number().int().min(0).max(6))
  .min(1, "Select at least one day of the week")
  .max(7);

export const CreateSeriesSchema = z.object({
  meetingId: z.uuid().optional(),
  workspaceId: z.uuid().optional(),
  title: z.string().trim().min(1, "Title is required").optional(),
  meetingUrl: z.url("Valid meeting URL is required").optional(),
  daysOfWeek: DaysOfWeekSchema,
  timeOfDay: TimeOfDaySchema,
  timezone: TimezoneSchema,
  autoJoin: z.boolean().optional().default(true),
});

export const UpdateSeriesSchema = z.object({
  title: z.string().trim().min(1).optional(),
  meetingUrl: z.url().optional(),
  daysOfWeek: DaysOfWeekSchema.optional(),
  timeOfDay: TimeOfDaySchema.optional(),
  timezone: TimezoneSchema.optional(),
  autoJoin: z.boolean().optional(),
  active: z.boolean().optional(),
});

export const CreateOccurrenceSchema = z.object({
  title: z.string().trim().min(1).optional(),
});

export type CreateSeriesInput = z.infer<typeof CreateSeriesSchema>;
export type UpdateSeriesInput = z.infer<typeof UpdateSeriesSchema>;
export type CreateOccurrenceInput = z.infer<typeof CreateOccurrenceSchema>;
