import { z } from "zod";

// Raw option values arrive as arrays, one entry per occurrence on the command
// line.

function atMostOnce<Schema extends z.ZodType>(flag: string, item: Schema) {
  return z
    .array(item, { error: `option --${flag} requires a value` })
    .max(1, { error: `option --${flag} may only be given once` })
    .optional()
    .transform((values) => values?.[0]);
}

export function stringOption(flag: string) {
  return atMostOnce(flag, z.string());
}

export function integerOption(flag: string) {
  return atMostOnce(
    flag,
    z.coerce
      .number({ error: `option --${flag} must be a number` })
      .int({ error: `option --${flag} must be an integer` })
      .nonnegative({ error: `option --${flag} must not be negative` }),
  );
}

export function enumOption<const Values extends readonly [string, ...string[]]>(
  flag: string,
  values: Values,
) {
  return atMostOnce(
    flag,
    z.enum(values, {
      error: `option --${flag} must be one of: ${values.join(", ")}`,
    }),
  );
}

export function numberChoiceOption<Value extends number>(
  flag: string,
  values: readonly Value[],
) {
  return atMostOnce(
    flag,
    z.coerce
      .number({ error: `option --${flag} must be a number` })
      .refine((value): value is Value => values.includes(value as Value), {
        error: `option --${flag} must be one of: ${values.join(", ")}`,
      }),
  );
}

// Written bare (--flag), or with an explicit value (--flag true, --flag=false)
// so that a flag can be turned off as plainly as it is turned on.
export function flagOption(flag: string) {
  return z
    .array(
      z.unknown().transform((value, ctx) => {
        if (value === true || value === "true") {
          return true;
        }
        if (value === "false") {
          return false;
        }
        ctx.addIssue({
          code: "custom",
          message: `option --${flag} must be true or false`,
        });
        return z.NEVER;
      }),
    )
    .max(1, { error: `option --${flag} may only be given once` })
    .optional()
    .transform((values) => values?.[0] ?? false);
}

function splitRepeats(values: readonly string[] | undefined): string[] {
  return (values ?? [])
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

export function repeatableOption(flag: string) {
  return z
    .array(z.string(), { error: `option --${flag} requires a value` })
    .optional()
    .transform(splitRepeats);
}

export function repeatableEnumOption<
  const Values extends readonly [string, ...string[]],
>(flag: string, values: Values) {
  return z
    .array(z.string(), { error: `option --${flag} requires a value` })
    .optional()
    .transform(splitRepeats)
    .pipe(
      z.array(
        z.enum(values, {
          error: `option --${flag} must be one of: ${values.join(", ")}`,
        }),
      ),
    );
}
