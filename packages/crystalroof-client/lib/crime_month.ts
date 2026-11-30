import { z } from "zod";

export const calendarMonthSchema = z
  .string()
  .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/, { error: "expected YYYY-MM" })
  .brand<"CalendarMonth">();

export type CalendarMonth = z.output<typeof calendarMonthSchema>;

export const crimeMonthSchema = z.union(
  [z.literal("latest"), calendarMonthSchema],
  { error: 'option --month must be "latest" or YYYY-MM' },
);

export type CrimeMonth = z.output<typeof crimeMonthSchema>;

export const crimeWindowMonthsSchema = z
  .number()
  .int()
  .min(1)
  .max(12)
  .brand<"CrimeWindowMonths">();

export type CrimeWindowMonths = z.output<typeof crimeWindowMonthsSchema>;
