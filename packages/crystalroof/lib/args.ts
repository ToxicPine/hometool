import { z } from "zod";

/**
 * Raw option shape for the tokenizer output: each declared option maps to the
 * list of values it was given on the command line. strictObject rejects
 * options the command does not declare.
 */
export function rawOptions<Name extends string>(names: readonly Name[]) {
  return z.strictObject(
    Object.fromEntries(
      names.map((name) => [name, z.array(z.unknown()).optional()]),
    ) as Record<Name, z.ZodOptional<z.ZodArray<z.ZodUnknown>>>,
  );
}

function issue(ctx: z.core.$RefinementCtx, name: string, message: string) {
  ctx.addIssue({ code: "custom", path: ["options", name], message });
}

/** An option that takes exactly one value and may not be repeated. */
export function singleValue(
  values: readonly unknown[] | undefined,
  name: string,
  ctx: z.core.$RefinementCtx,
): string | undefined {
  if (values === undefined || values.length === 0) {
    return undefined;
  }
  if (values.length > 1) {
    issue(ctx, name, `option --${name} may only be given once`);
    return undefined;
  }
  if (values[0] === true) {
    issue(ctx, name, `option --${name} requires a value`);
    return undefined;
  }
  return String(values[0]);
}

/**
 * An option that may be repeated and also accepts comma-separated values,
 * e.g. `--mode tube --mode dlr` or `--mode tube,dlr`. Duplicate values are
 * rejected as contradictory input.
 */
export function multiValue(
  values: readonly unknown[] | undefined,
  name: string,
  ctx: z.core.$RefinementCtx,
): string[] | undefined {
  if (values === undefined || values.length === 0) {
    return undefined;
  }
  const collected: string[] = [];
  for (const value of values) {
    if (value === true) {
      issue(ctx, name, `option --${name} requires a value`);
      return undefined;
    }
    for (const part of String(value).split(",")) {
      if (part === "") {
        issue(ctx, name, `option --${name} has an empty value`);
        return undefined;
      }
      collected.push(part);
    }
  }
  if (new Set(collected).size !== collected.length) {
    issue(ctx, name, `option --${name} has duplicate values`);
    return undefined;
  }
  return collected;
}

/** An option that takes one integer value within an inclusive range. */
export function integerValue(
  values: readonly unknown[] | undefined,
  name: string,
  ctx: z.core.$RefinementCtx,
  constraints: { min: number; max: number; multipleOf?: number },
): number | undefined {
  const raw = singleValue(values, name, ctx);
  if (raw === undefined) {
    return undefined;
  }
  const { min, max, multipleOf } = constraints;
  const value = Number(raw);
  if (
    !Number.isInteger(value) || value < min || value > max ||
    (multipleOf !== undefined && value % multipleOf !== 0)
  ) {
    issue(
      ctx,
      name,
      `option --${name} must be an integer between ${min} and ${max}${
        multipleOf === undefined ? "" : ` and a multiple of ${multipleOf}`
      }`,
    );
    return undefined;
  }
  return value;
}

/**
 * Wrap a schema so it also accepts undefined without marking the object key
 * optional; this keeps `.pipe()` targets structurally identical to the
 * `{ value: T | undefined }` objects our transforms produce. A failing union
 * reports its own message, so pass the user-facing error here rather than on
 * the inner schema.
 */
export function maybe<Schema extends z.ZodType>(
  schema: Schema,
  error?: string | ((issue: { input: unknown }) => string),
) {
  return z.union(
    [schema, z.undefined()],
    error === undefined ? {} : { error },
  );
}

/** A boolean switch: bare `--flag`, or an explicit `--flag=true|false`. */
export function toggle(
  values: readonly unknown[] | undefined,
  name: string,
  ctx: z.core.$RefinementCtx,
): boolean {
  if (values === undefined || values.length === 0) {
    return false;
  }
  if (values.length > 1) {
    issue(ctx, name, `option --${name} may only be given once`);
    return false;
  }
  if (values[0] === true || values[0] === "true") {
    return true;
  }
  if (values[0] === "false") {
    return false;
  }
  issue(
    ctx,
    name,
    `option --${name} is a switch; use --${name} or --${name}=false`,
  );
  return false;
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
