import { z } from "zod";
import { enumOption, repeatableOption } from "@hometool/misc/options";
import type { QueryParams } from "./api.ts";
import { locationSchema } from "./location.ts";

// The generic option shapes are shared with every other CLI here; what
// follows are the Crystal Roof-specific ones, built on the same primitives.
export {
  enumOption,
  flagOption,
  rangedIntegerOption,
  stringOption,
} from "@hometool/misc/options";

/** The single <location> positional every area command takes. */
export const locationPositional = z.tuple([locationSchema], {
  error: "expected exactly one <location> argument",
});

/**
 * An enum option whose vocabulary is read from a generated schema at
 * runtime, so help text and validation can never drift from the OpenAPI
 * document.
 */
export function generatedEnumOption(
  flag: string,
  values: readonly string[],
): z.ZodType<string | undefined, unknown[] | undefined> {
  // Destructured rather than cast: an OpenAPI enum with no members would be
  // a broken schema, and this is the moment to say so.
  const [first, ...rest] = values;
  if (first === undefined) {
    throw new Error(`generated schema for --${flag} declares an empty enum`);
  }
  return enumOption(flag, [first, ...rest]);
}

/**
 * A repeatable, comma-separable option drawn from a generated vocabulary,
 * e.g. `--mode tube --mode dlr` or `--mode tube,dlr`. Whitespace around
 * commas is trimmed (matching the comma-list convention this builds on);
 * empty parts and duplicates are rejected as contradictory input. Absent
 * means "no filter", carried as undefined so call sites can omit the
 * parameter entirely.
 */
export function generatedEnumListOption(
  flag: string,
  allowed: readonly string[],
): z.ZodType<string[] | undefined, unknown[] | undefined> {
  return repeatableOption(flag).transform((values, ctx) => {
    if (values.length === 0) {
      return undefined;
    }
    const collected: string[] = [];
    for (const value of values) {
      for (const rawPart of value.split(",")) {
        const part = rawPart.trim();
        if (part === "") {
          ctx.addIssue({
            code: "custom",
            message: `option --${flag} has an empty value`,
          });
          return z.NEVER;
        }
        collected.push(part);
      }
    }
    const invalid = collected.filter((value) => !allowed.includes(value));
    if (invalid.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: `option --${flag} has invalid value${
          invalid.length === 1 ? "" : "s"
        } ${invalid.map((value) => `"${value}"`).join(", ")}; allowed: ${
          allowed.join(", ")
        }`,
      });
      return z.NEVER;
    }
    if (new Set(collected).size !== collected.length) {
      ctx.addIssue({
        code: "custom",
        message: `option --${flag} has duplicate values`,
      });
      return z.NEVER;
    }
    return collected;
  });
}

/**
 * The query parameters actually given: absent values (undefined) and off
 * switches (false) drop out, so the request carries exactly what the user
 * asked for and the API's own defaults apply to the rest.
 *
 * The result is handed back as the generated operation's own parameter type.
 * Those types narrow each enum to the OpenAPI vocabulary, and every option
 * was validated against that same vocabulary — read from the generated schema
 * at startup — so this is the one place that has to say so.
 */
export function givenParams<Params extends QueryParams>(
  params: QueryParams,
): Params {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) =>
      value !== undefined && value !== false
    ),
  ) as Params;
}

/**
 * The vocabulary of an enum nested in a generated zod schema (unwrapping
 * default, optional and array wrappers), so help texts and validation always
 * match the OpenAPI document.
 */
export function generatedEnumValues(
  schema: z.core.$ZodType,
): readonly string[] {
  if (schema instanceof z.ZodEnum) {
    return schema.options.map(String);
  }
  if (schema instanceof z.ZodArray) {
    return generatedEnumValues(schema.element);
  }
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodDefault) {
    return generatedEnumValues(schema.unwrap());
  }
  // A union of literals — the generated shape for a numeric range — would
  // otherwise pass for an enum and hand back schema objects typed as strings.
  throw new Error(
    `generated schema of type ${schema._zod.def.type} declares no enum`,
  );
}
