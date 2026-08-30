import { z } from "zod";
import { enumOption, repeatableOption } from "@hometool/misc/options";
import { locationSchema } from "./location.ts";

// The generic option shapes are shared with every other CLI here; what
// follows are the Crystal Roof-specific ones, built on the same primitives.
export {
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
  return enumOption(flag, values as readonly string[] as [string, ...string[]]);
}

/**
 * A repeatable, comma-separable option drawn from a generated vocabulary,
 * e.g. `--mode tube --mode dlr` or `--mode tube,dlr`. Empty parts and
 * duplicates are rejected as contradictory input. Absent means "no filter",
 * carried as undefined so call sites can omit the parameter entirely.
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
      for (const part of value.split(",")) {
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
 */
export function givenParams<Params extends Record<string, unknown>>(
  params: Params,
): Partial<Params> {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) =>
      value !== undefined && value !== false
    ),
  ) as Partial<Params>;
}

/**
 * Extract the allowed values of an enum nested in a generated zod schema
 * (unwrapping default/optional/array wrappers), so help texts and validation
 * always match the OpenAPI document.
 */
export function enumValues(schema: unknown): readonly string[] {
  let node = schema as Record<string, unknown> | undefined;
  for (let depth = 0; node !== undefined && depth < 8; depth++) {
    const options = (node as { options?: unknown }).options;
    if (Array.isArray(options)) {
      return options as string[];
    }
    const def = node.def as Record<string, unknown> | undefined;
    node = (def?.innerType ?? def?.element) as
      | Record<string, unknown>
      | undefined;
  }
  throw new Error("generated schema does not contain an enum");
}
