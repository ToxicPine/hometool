import { z } from "zod";

const FULL_POSTCODE = /^[A-Za-z]{1,2}\d[A-Za-z\d]?\s?\d[A-Za-z]{2}$/;

export const postcodeSchema = z
  .string()
  .regex(FULL_POSTCODE, {
    error: 'expected a full UK postcode such as "W6 0WW"',
  })
  .transform((postcode) => postcode.replaceAll(" ", "").toUpperCase())
  .brand<"Postcode">();

export type Postcode = z.output<typeof postcodeSchema>;

export const postcodeArgumentHelp = `Arguments:
  <postcode>  Full UK postcode, with or without a space (for example W6 0WW)`;
