import { z } from "zod";

// Raw option values arrive from @hometool/cli as arrays, one entry per
// occurrence on the command line. These collapse them to the shapes commands
// actually want. Pass the bare option name — the helper writes the dashes, so
// the name always matches the key in the command's `options` descriptor.

// The tokenizer pushes `true` for an option given without a value, so every
// value-taking helper must reject it by name rather than letting the item
// schema produce a raw type error (or, worse, coerce it: Number(true) is 1).
function suppliedValue(flag: string) {
  return z.unknown().transform((value, ctx) => {
    if (value === true) {
      ctx.addIssue({
        code: "custom",
        message: `option --${flag} requires a value`,
      });
      return z.NEVER;
    }
    return value;
  });
}

function atMostOnce<Schema extends z.ZodType>(flag: string, item: Schema) {
  return z
    .array(suppliedValue(flag).pipe(item))
    .max(1, { error: `option --${flag} may only be given once` })
    .optional()
    .transform((values) => values?.[0]);
}

// Number() turns "" and whitespace into 0, so numeric options insist on a
// digit being present before coercing.
function numericValue(flag: string) {
  return z
    .string({ error: `option --${flag} must be a number` })
    .refine((value) => value.trim() !== "" && !Number.isNaN(Number(value)), {
      error: `option --${flag} must be a number`,
    })
    .transform(Number);
}

export function stringOption(
  flag: string,
): z.ZodType<string | undefined, unknown[] | undefined> {
  return atMostOnce(flag, z.string());
}

export function integerOption(
  flag: string,
): z.ZodType<number | undefined, unknown[] | undefined> {
  return atMostOnce(
    flag,
    numericValue(flag).pipe(
      z
        .number()
        .int({ error: `option --${flag} must be an integer` })
        .nonnegative({ error: `option --${flag} must not be negative` }),
    ),
  );
}

/**
 * An integer option constrained to an inclusive range. Every failure —
 * not a number, fractional, out of range, off the grid — gets the same
 * message, because the user's fix is the same: read the allowed range.
 */
export function rangedIntegerOption(
  flag: string,
  constraints: { min: number; max: number; multipleOf?: number },
): z.ZodType<number | undefined, unknown[] | undefined> {
  const { min, max, multipleOf } = constraints;
  const message =
    `option --${flag} must be an integer between ${min} and ${max}${
      multipleOf === undefined ? "" : ` and a multiple of ${multipleOf}`
    }`;
  return atMostOnce(
    flag,
    z.string({ error: message }).transform((value, ctx) => {
      const parsed = Number(value);
      if (
        value.trim() === "" || !Number.isInteger(parsed) || parsed < min ||
        parsed > max || (multipleOf !== undefined && parsed % multipleOf !== 0)
      ) {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return parsed;
    }),
  );
}

export function enumOption<const Values extends readonly [string, ...string[]]>(
  flag: string,
  values: Values,
): z.ZodType<Values[number] | undefined, unknown[] | undefined> {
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
): z.ZodType<Value | undefined, unknown[] | undefined> {
  return atMostOnce(
    flag,
    numericValue(flag).refine(
      (value): value is Value => values.some((allowed) => allowed === value),
      {
        error: `option --${flag} must be one of: ${values.join(", ")}`,
      },
    ),
  );
}

/**
 * A switch, given at most once: bare `--flag`, or with an explicit value as
 * `--flag true` / `--flag=false`, so it can be turned off as plainly as on.
 */
export function flagOption(
  flag: string,
): z.ZodType<boolean, unknown[] | undefined> {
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

/** One value per occurrence, kept verbatim — values may contain commas. */
export function repeatableOption(
  flag: string,
): z.ZodType<string[], unknown[] | undefined> {
  return z
    .array(suppliedValue(flag).pipe(z.string()))
    .optional()
    .transform((values) => values ?? []);
}

function splitList(values: readonly string[] | undefined): string[] {
  return (values ?? [])
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

/**
 * Repeatable, and each occurrence may itself be a comma-separated list. Only
 * for vocabularies that cannot contain a comma — never for paths or
 * coordinates.
 */
export function commaListOption(
  flag: string,
): z.ZodType<string[], unknown[] | undefined> {
  return z
    .array(suppliedValue(flag).pipe(z.string()))
    .optional()
    .transform(splitList);
}

export function commaListEnumOption<
  const Values extends readonly [string, ...string[]],
>(
  flag: string,
  values: Values,
): z.ZodType<Values[number][], unknown[] | undefined> {
  return z
    .array(suppliedValue(flag).pipe(z.string()))
    .optional()
    .transform(splitList)
    .pipe(
      z.array(
        z.enum(values, {
          error: `option --${flag} must be one of: ${values.join(", ")}`,
        }),
      ),
    );
}
