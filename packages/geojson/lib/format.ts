import { readFile, rename, rm, writeFile } from "node:fs/promises";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { z } from "zod";
import { CliError, renderIssues } from "@hometool/cli/error";
import {
  GeoJSONFeatureCollectionSchema,
  GeoJSONFeatureSchema,
} from "zod-geojson";

// Every feature carries an id so that regions can be selected as path#id and
// so that operations can say which features they consumed. Unknown members are
// preserved on the way through, which is why the schemas are loose.
export type InputFeature = Feature<Geometry> & { id: string | number } & Record<
    string,
    unknown
  >;

export type InputFeatureCollection = Omit<FeatureCollection, "features"> & {
  features: InputFeature[];
} & Record<string, unknown>;

/**
 * What a command writes. `sources` is the format's own member — plain
 * GeoJSON has nowhere to keep the inputs' foreign members — so the type
 * says so rather than pretending the output is an ordinary
 * FeatureCollection.
 */
export type OutputFeatureCollection = Omit<FeatureCollection, "features"> & {
  sources?: unknown[];
  features: Feature<Geometry>[];
};

const inputFeatureSchema = GeoJSONFeatureSchema.safeExtend({
  id: z.union([z.string(), z.number()], {
    error: "feature must carry a string or number id",
  }),
}).loose();

const inputFeatureCollectionSchema: z.ZodType<InputFeatureCollection, unknown> =
  GeoJSONFeatureCollectionSchema.safeExtend({
    features: z.array(inputFeatureSchema),
  })
    .loose()
    .superRefine(({ features }, ctx) => {
      const ids = new Set<string>();
      for (let index = 0; index < features.length; index++) {
        const id = String(features[index].id);
        if (ids.has(id)) {
          ctx.addIssue({
            code: "custom",
            path: ["features", index, "id"],
            message: `duplicate feature id ${JSON.stringify(id)}`,
          });
        }
        ids.add(id);
      }
    });

/** A collection whose features may or may not carry ids. */
export type UnkeyedFeatureCollection = z.output<
  typeof GeoJSONFeatureCollectionSchema
> &
  Record<string, unknown>;

function parseGeoJSON<Output>(
  schema: z.ZodType<Output>,
  document: unknown,
  source?: string,
): Output {
  const parsed = schema.safeParse(document);
  if (parsed.success) {
    return parsed.data;
  }
  // Every issue, not just the first: a missing id must not hide the
  // coordinate error that is actually worth fixing.
  throw new CliError(
    `invalid GeoJSON${source === undefined ? "" : ` in ${source}`}:\n${renderIssues(
      parsed.error,
    )}`,
  );
}

/**
 * Parses a FeatureCollection without insisting on feature ids — the shape a
 * remote API hands back, before ids are minted for it.
 * {@linkcode readFeatureCollection} is the strict counterpart: it requires a
 * unique id on every feature and refuses duplicates.
 */
export function parseUnkeyedFeatureCollection(
  document: unknown,
  source?: string,
): UnkeyedFeatureCollection {
  return parseGeoJSON(GeoJSONFeatureCollectionSchema, document, source);
}

/**
 * Reads a file as the keyed FeatureCollection every command works with:
 * each feature carries an id, and duplicate ids are refused.
 */
export async function readFeatureCollection(
  path: string,
  signal: AbortSignal,
): Promise<InputFeatureCollection> {
  let text: string;
  try {
    text = await readFile(path, { encoding: "utf8", signal });
  } catch (error: unknown) {
    // An interrupt is not a read failure: let it surface as one.
    if (signal.aborted) {
      throw error;
    }
    throw new CliError(`could not read ${path}`, { cause: error });
  }
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (error: unknown) {
    throw new CliError(`invalid GeoJSON in ${path}`, { cause: error });
  }
  return parseGeoJSON(inputFeatureCollectionSchema, document, path);
}

/**
 * Every command promises unique feature ids in its output, so clashing
 * inputs are refused up front rather than silently merged.
 */
export function requireUniqueFeatureIds(
  collections: Iterable<InputFeatureCollection>,
): void {
  const seen = new Set<string>();
  for (const collection of collections) {
    for (const feature of collection.features) {
      const id = String(feature.id);
      if (seen.has(id)) {
        throw new CliError(
          `duplicate feature id ${JSON.stringify(id)} across input files`,
        );
      }
      seen.add(id);
    }
  }
}

/**
 * Collects the input collections' foreign members as `sources` entries so
 * no upstream information is lost. A previous run's own `sources` member is
 * re-emitted flat — never wrapped another level deeper on each re-run —
 * while a `sources` member of any other shape is left where it was found,
 * as the foreign member it is.
 */
export function collectSourceMetadata(
  collections: Iterable<InputFeatureCollection>,
): unknown[] {
  return [...collections].flatMap((collection) => {
    const { type: _type, features: _features, ...metadata } = collection;
    const { sources, ...rest } = metadata;
    if (!Array.isArray(sources)) {
      return Object.keys(metadata).length === 0 ? [] : [metadata];
    }
    return [...sources, ...(Object.keys(rest).length === 0 ? [] : [rest])];
  });
}

/** The one way a command writes its result file. */
export async function writeFeatureCollection(
  path: string,
  sources: readonly unknown[],
  features: readonly Feature<Geometry>[],
  signal: AbortSignal,
): Promise<void> {
  const output: OutputFeatureCollection = {
    ...(sources.length === 0 ? {} : { sources: [...sources] }),
    type: "FeatureCollection",
    features: [...features],
  };
  // Commands routinely rewrite one of their own inputs, so the target is
  // replaced only once the whole document is on disk: a crash mid-write
  // would otherwise destroy the input it was reading from.
  const pendingPath = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(pendingPath, JSON.stringify(output, null, 2) + "\n", {
      signal,
    });
    await rename(pendingPath, path);
  } catch (error: unknown) {
    await rm(pendingPath).catch(() => undefined);
    // An interrupt is not a write failure: let it surface as one.
    if (signal.aborted) {
      throw error;
    }
    throw new CliError(`could not write ${path}`, { cause: error });
  }
}
