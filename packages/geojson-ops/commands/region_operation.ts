import intersect from "@turf/intersect";
import union from "@turf/union";
import type { CommandDescriptor } from "@hometool/cli/command";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { z } from "zod";
import { CliError } from "@hometool/cli/error";
import {
  collectSourceMetadata,
  type RegionFeature,
  regionHelp,
  regionOption,
  regionOptionDescriptor,
  requireUniqueFeatureIds,
  resolveRegionInputs,
  writeFeatureCollection,
} from "@hometool/geojson";
import { encoder, writeJson } from "@hometool/misc/encoding";
import { envSchema, exitCodesHelp } from "../lib/env.ts";

const argsSchema = z.object({
  options: z.strictObject({
    input: regionOption("input"),
  }),
  positionals: z.tuple([z.string()], {
    error: "expected exactly one <output-file> argument",
  }),
}).transform(({ options, positionals }, ctx) => {
  if (options.input.length < 2) {
    ctx.addIssue({
      code: "custom",
      path: ["options", "input"],
      message: "expected at least two --input (-i) options",
    });
    return z.NEVER;
  }
  return { inputs: options.input, outputFile: positionals[0] };
});

// Regions, under the name these commands have always given them.
const optionDescriptors = {
  input: { ...regionOptionDescriptor, aliases: ["i"] },
};

// An id long enough to stop being read is worth no more than a fingerprint.
const MAX_JOINED_IDS = 64;

/**
 * The id of the feature an operation produces, derived from the operation
 * and the regions it consumed: re-running over the same regions rewrites
 * the same id, so a path#id reference into the output goes on naming the
 * same feature rather than breaking on every run.
 */
async function derivedFeatureId(
  operationName: string,
  consumedIds: readonly string[],
): Promise<string> {
  // Percent-encoding each id first keeps "+" as pure punctuation: without
  // it, consuming the single region "a+b" and consuming the pair a, b would
  // derive the same id.
  const joined = [...consumedIds].sort().map(encodeURIComponent).join("+");
  if (joined.length <= MAX_JOINED_IDS) {
    return `${operationName}:${joined}`;
  }
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(joined));
  const fingerprint = Array.from(
    new Uint8Array(digest).slice(0, 6),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${operationName}:${fingerprint}`;
}

/**
 * What the consumed regions leave behind in the new feature's
 * properties.sources: each of them without the geometry just replaced, and
 * without an empty properties object.
 *
 * A region that is itself an earlier run's result carries sources of its
 * own, and those entries come through flat — the policy
 * {@linkcode collectSourceMetadata} applies to a collection's sources — so
 * a chain of these operations never nests them deeper. A `sources` member
 * of any other shape is left where it was found.
 */
function consumedRegionMetadata(regions: readonly RegionFeature[]): unknown[] {
  return regions.flatMap((region) => {
    const { type: _type, geometry: _geometry, properties, ...rest } = region;
    const { sources, ...withoutSources } = properties ?? {};
    const inherits = Array.isArray(sources);
    const kept = inherits ? withoutSources : properties ?? {};
    return [
      ...(inherits ? sources : []),
      {
        ...rest,
        ...(Object.keys(kept).length === 0 ? {} : { properties: kept }),
      },
    ];
  });
}

function helpForOperation(operationName: string): string {
  return `Arguments:
  <output-file>            Output GeoJSON file

Replaces the selected regions with one feature holding their ${operationName}
as a MultiPolygon. Features that were not selected are kept unchanged, and
the consumed regions' own members survive in the new feature's
properties.sources — flat, as the collection's own "sources" are, so
chaining these operations never nests them deeper.

The new feature's id says what produced it: "${operationName}:" followed by the
consumed regions' ids, sorted, percent-encoded and joined with "+", or by
a short hash of them once that would run past ${MAX_JOINED_IDS} characters.
Re-running over the same regions writes the same id, so a path#id
reference into the output keeps naming the same feature.

${regionHelp}

Foreign members of the input collections are kept as entries in a
top-level "sources" array.

${exitCodesHelp}`;
}

type RegionOperation = (
  features: FeatureCollection<Polygon | MultiPolygon>,
) => { geometry: Polygon | MultiPolygon } | null;

function createRegionOperationCommand({
  description,
  operationName,
  operation,
  emptyResultError,
}: {
  description: string;
  operationName: string;
  operation: RegionOperation;
  emptyResultError: string;
}) {
  return {
    description,
    options: optionDescriptors,
    help: helpForOperation(operationName),
    argsSchema,
    envSchema,
    async run({ args, signal, stdout }) {
      const { files, regions } = await resolveRegionInputs(args.inputs, signal);
      const collections = files.map(({ collection }) => collection);
      requireUniqueFeatureIds(collections);
      const combined = operation({
        type: "FeatureCollection",
        features: regions,
      });
      // A null result would otherwise serialize as a MultiPolygon with no
      // coordinates — a degenerate feature many tools reject; refuse it.
      if (combined === null) {
        throw new CliError(emptyResultError);
      }
      const consumedIds = regions.map(({ id }) => String(id));
      const featureId = await derivedFeatureId(operationName, consumedIds);
      const preserved = files.flatMap(({ collection, selectedIds }) =>
        collection.features.filter(({ id }) => !selectedIds.has(String(id)))
      );
      // The derived id is not negotiable, so a feature already holding it is
      // a clash to report rather than an id to work around.
      if (preserved.some(({ id }) => String(id) === featureId)) {
        throw new CliError(
          `feature ${
            JSON.stringify(featureId)
          } already exists and was not consumed by this ${operationName}`,
        );
      }
      await writeFeatureCollection(
        args.outputFile,
        collectSourceMetadata(collections),
        [...preserved, {
          type: "Feature",
          id: featureId,
          properties: { sources: consumedRegionMetadata(regions) },
          geometry: {
            type: "MultiPolygon",
            coordinates: combined.geometry.type === "Polygon"
              ? [combined.geometry.coordinates]
              : combined.geometry.coordinates,
          },
        }],
        signal,
      );
      await writeJson(stdout, {
        consumedRegions: consumedIds,
        featureId,
        preservedFeatures: preserved.length,
        outputFile: args.outputFile,
      });
      return 0;
    },
  } satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
}

export const unionCommand = createRegionOperationCommand({
  description: "Replace selected regions with their combined area",
  operationName: "union",
  operation: union,
  emptyResultError: "the selected regions produced no combined area",
});

export const intersectionCommand = createRegionOperationCommand({
  description: "Replace selected regions with their shared area",
  operationName: "intersection",
  operation: intersect,
  emptyResultError: "the selected regions do not intersect",
});
