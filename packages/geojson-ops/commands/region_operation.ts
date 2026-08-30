import intersect from "@turf/intersect";
import union from "@turf/union";
import type { CommandDescriptor } from "@hometool/cli/command";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { z } from "zod";
import { CliError } from "@hometool/cli/error";
import { regionSelectionSchema, resolveRegionInputs } from "@hometool/geojson";
import {
  collectSourceMetadata,
  requireUniqueFeatureIds,
  writeFeatureCollection,
} from "../lib/output.ts";

const argsSchema = z.object({
  options: z.strictObject({
    input: z.array(regionSelectionSchema).optional(),
  }),
  positionals: z.tuple([z.string()], {
    error: "expected exactly one <output-file> argument",
  }),
}).transform(({ options, positionals }, ctx) => {
  const inputs = options.input ?? [];
  if (inputs.length < 2) {
    ctx.addIssue({
      code: "custom",
      path: ["options", "input"],
      message: "expected at least two --input (-i) options",
    });
    return z.NEVER;
  }
  return { inputs, outputFile: positionals[0] };
});

const envSchema = z.object({});

const optionDescriptors = {
  input: {
    aliases: ["i"],
    value: "<path[#id]>",
    description: "Region file (repeatable; add #id if it has several)",
  },
};

function helpFor(operationName: string): string {
  return `Arguments:
  <output-file>            Output GeoJSON file

Replaces the selected regions with one feature holding their ${operationName}
as a MultiPolygon, under a fresh id. Features that were not selected are
kept unchanged, and the consumed regions' own members survive in the new
feature's properties.sources.

Region files must be GeoJSON FeatureCollections whose features each carry
a unique id; add #id to pick one when a file holds several. Foreign
members of the input collections are kept as entries in a top-level
"sources" array.`;
}

type RegionOperation = (
  features: FeatureCollection<Polygon | MultiPolygon>,
) => { geometry: Polygon | MultiPolygon } | null;

function createRegionOperationCommand(
  description: string,
  operationName: string,
  operation: RegionOperation,
  emptyResultError: string,
) {
  return {
    description,
    options: optionDescriptors,
    help: helpFor(operationName),
    argsSchema,
    envSchema,
    async run({ args, signal }) {
      const { files, regions } = await resolveRegionInputs(args.inputs, signal);
      const featureIds = new Set<string>();
      requireUniqueFeatureIds(files.map((file) => file.collection));
      for (const file of files) {
        for (const feature of file.collection.features) {
          featureIds.add(String(feature.id));
        }
      }
      const operationResult = operation({
        type: "FeatureCollection",
        features: regions,
      });
      // A null result would otherwise serialize as a MultiPolygon with no
      // coordinates — a degenerate feature many tools reject; refuse it.
      if (operationResult === null) {
        throw new CliError(emptyResultError);
      }
      let outputId: string;
      do {
        outputId = Array.from(
          crypto.getRandomValues(new Uint8Array(6)),
          (byte) => byte.toString(16).padStart(2, "0"),
        ).join("");
      } while (featureIds.has(outputId));
      const preservedFeatures = files.flatMap((file) =>
        file.collection.features.filter((feature) =>
          !file.selectedIds.has(String(feature.id))
        )
      );
      const sourceRegionMetadata = regions.map((region) => {
        const {
          type: _type,
          geometry: _geometry,
          ...metadata
        } = region;
        return metadata;
      });
      await writeFeatureCollection(
        args.outputFile,
        collectSourceMetadata(files.map((file) => file.collection)),
        [...preservedFeatures, {
          type: "Feature",
          id: outputId,
          properties: {
            sources: sourceRegionMetadata,
          },
          geometry: {
            type: "MultiPolygon",
            coordinates: operationResult.geometry.type === "Polygon"
              ? [operationResult.geometry.coordinates]
              : operationResult.geometry.coordinates,
          },
        }],
        signal,
      );
      return 0;
    },
  } satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
}

export const unionCommand = createRegionOperationCommand(
  "Replace selected regions with their combined area",
  "union",
  union,
  "the selected regions produced no combined area",
);

export const intersectionCommand = createRegionOperationCommand(
  "Replace selected regions with their shared area",
  "intersection",
  intersect,
  "the selected regions do not intersect",
);
