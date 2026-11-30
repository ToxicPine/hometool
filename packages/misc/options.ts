import { z } from "zod";

// Raw option values arrive from @hometool/cli as arrays, one entry per
// occurrence on the command line. These collapse them to the shapes commands
// actually want. Pass the bare option name — the helper writes the dashes, so
// the name always matches the key in the command's `options` descriptor.

/** One occurrence: its value, or `true` for a bare flag. Mirrors RawArgs. */
export type OptionValue = string | true;

export type OptionSchema<Out> = z.ZodType<Out, OptionValue[] | undefined>;

// The tokenizer pushes `true` for an option given without a value, so every
// value-taking helper must reject it by name rather than letting the item
// schema produce a raw type error (or, worse, coerce it: Number(true) is 1).
function requireValue(flag: string) {
  return z.custom<OptionValue>().transform((value, ctx) => {
    if (value !== true) {
      return value;
    }
    ctx.addIssue({
      code: "custom",
      message: `option --${flag} requires a value`,
    });
    return z.NEVER;
  });
}

/** At most one occurrence, unwrapped: absent stays absent. */
function atMostOnce<Schema extends z.ZodType>(
  flag: string,
  occurrence: Schema,
) {
  return z
    .array(occurrence)
    .max(1, { error: `option --${flag} may only be given once` })
    .optional()
    .transform((values) => values?.[0]);
}

/** The value of an option given at most once, each occurrence carrying one. */
export function valueOption<Schema extends z.ZodType<unknown, string>>(
  flag: string,
  item: Schema,
): OptionSchema<z.output<Schema> | undefined> {
  return atMostOnce(flag, requireValue(flag).pipe(item));
}

// Number() turns "" and whitespace into 0 and "1e999" into Infinity, so
// numeric options insist on a finite number being spelled out.
function numericValue(flag: string) {
  const message = `option --${flag} must be a number`;
  return z
    .string({ error: message })
    .refine((value) => value.trim() !== "" && Number.isFinite(Number(value)), {
      error: message,
    })
    .transform(Number);
}

export function stringOption(flag: string): OptionSchema<string | undefined> {
  return valueOption(flag, z.string());
}

/**
 * An integer option, non-negative by default. Give `min` when the command's
 * own floor is higher — `--page` counts from 1 — so the bound is stated once
 * here rather than re-checked by hand afterwards.
 */
export function integerOption(
  flag: string,
  { min = 0 }: { min?: number } = {},
): OptionSchema<number | undefined> {
  return valueOption(
    flag,
    numericValue(flag).pipe(
      z
        .number()
        .int({ error: `option --${flag} must be an integer` })
        .min(min, {
          error:
            min === 0
              ? `option --${flag} must not be negative`
              : `option --${flag} must be at least ${min}`,
        }),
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
): OptionSchema<number | undefined> {
  const { min, max, multipleOf } = constraints;
  if (min > max) {
    throw new Error(
      `rangedIntegerOption("${flag}"): min ${min} is above max ${max}`,
    );
  }
  if (
    multipleOf !== undefined &&
    !(Number.isInteger(multipleOf) && multipleOf > 0)
  ) {
    throw new Error(
      `rangedIntegerOption("${flag}"): multipleOf must be a positive integer, got ${multipleOf}`,
    );
  }
  const message = `option --${flag} must be an integer between ${min} and ${max}${
    multipleOf === undefined ? "" : ` and a multiple of ${multipleOf}`
  }`;
  return valueOption(
    flag,
    z.string({ error: message }).transform((value, ctx) => {
      const parsed = Number(value);
      if (
        value.trim() === "" ||
        !Number.isInteger(parsed) ||
        parsed < min ||
        parsed > max ||
        (multipleOf !== undefined && parsed % multipleOf !== 0)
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
): OptionSchema<Values[number] | undefined> {
  return valueOption(
    flag,
    z.enum(values, {
      error: `option --${flag} must be one of: ${values.join(", ")}`,
    }),
  );
}

export function numberChoiceOption<Value extends number>(
  flag: string,
  values: readonly [Value, ...Value[]],
): OptionSchema<Value | undefined> {
  return valueOption(
    flag,
    numericValue(flag).pipe(
      z.literal(values, {
        error: `option --${flag} must be one of: ${values.join(", ")}`,
      }),
    ),
  );
}

/**
 * A switch, given at most once: bare `--flag`, or with an explicit value as
 * `--flag true` / `--flag=false`, so it can be turned off as plainly as on.
 * Absent stays undefined, which is not the same answer as `--flag=false`.
 */
export function flagOption(flag: string): OptionSchema<boolean | undefined> {
  return atMostOnce(
    flag,
    z.custom<OptionValue>().transform((value, ctx) => {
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
  );
}

/** One value per occurrence, kept verbatim — values may contain commas. */
export function repeatableOption(flag: string): OptionSchema<string[]> {
  return z
    .array(requireValue(flag))
    .optional()
    .transform((values) => values ?? []);
}

/**
 * Repeatable, and each occurrence may itself be a comma-separated list. Only
 * for vocabularies that cannot contain a comma — never for paths or
 * coordinates. An empty part is a typo, not a way to say "no filter".
 */
export function commaListOption(flag: string): OptionSchema<string[]> {
  return repeatableOption(flag).transform((values, ctx) => {
    const parts = values.flatMap((value) =>
      value.split(",").map((part) => part.trim()),
    );
    if (parts.some((part) => part === "")) {
      ctx.addIssue({
        code: "custom",
        message: `option --${flag} has an empty value`,
      });
      return z.NEVER;
    }
    return parts;
  });
}

export function commaListEnumOption<
  const Values extends readonly [string, ...string[]],
>(flag: string, values: Values): OptionSchema<Values[number][]> {
  return commaListOption(flag).transform((parts, ctx) => {
    const isAllowed = (part: string): part is Values[number] =>
      values.includes(part);
    const allowed = parts.filter(isAllowed);
    if (allowed.length === parts.length) {
      return allowed;
    }
    const invalid = parts.filter((part) => !isAllowed(part));
    ctx.addIssue({
      code: "custom",
      message: `option --${flag} has invalid value${
        invalid.length === 1 ? "" : "s"
      } ${invalid.map((value) => `"${value}"`).join(", ")}; allowed: ${values.join(
        ", ",
      )}`,
    });
    return z.NEVER;
  });
}
