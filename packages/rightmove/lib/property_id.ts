import { z } from "zod";

const message =
  "property id must be the digits from a /properties/<id> URL, e.g. 92408700";

/**
 * A listing id as it is typed: digits only. `z.coerce.number()` would also
 * accept "1e3", " 12" and "0x10", none of which is an id anyone has.
 */
export const propertyIdSchema: z.ZodType<number, string> = z
  .string()
  .regex(/^\d+$/, { error: message })
  .transform(Number)
  .pipe(z.number().positive({ error: message }));
