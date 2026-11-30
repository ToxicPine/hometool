import { commaListOption } from "@hometool/misc/options";
import { z } from "zod";

const countryCode = z
  .string()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, {
    error: (issue) =>
      `country must be a two-letter ISO code, got ${JSON.stringify(
        issue.input,
      )}`,
  });

/** Required, repeatable ISO-2 country codes, normalised and deduplicated. */
export const countriesOption = commaListOption("country")
  .pipe(
    z.array(countryCode).min(1, {
      error: "expected at least one --country (-c), e.g. GB",
    }),
  )
  .transform((countries) => [...new Set(countries)]);
