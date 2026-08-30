import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import union from "@turf/union";
import type { CommandDescriptor } from "@hometool/cli/command";
import type { Feature, MultiPoint, Point } from "geojson";
import { z } from "zod";
import { CliError } from "@hometool/cli/error";
import {
  readFeatureCollection,
  regionSelectionSchema,
  resolveRegionInputs,
} from "@hometool/geojson";
import {
  collectSourceMetadata,
  writeFeatureCollection,
} from "../lib/output.ts";

const argsSchema = z.object({
  options: z.strictObject({
    input: z.array(z.string()).optional(),
    region: z.array(regionSelectionSchema).optional(),
  }),
  positionals: z.tuple([z.string()], {
    error: "expected exactly one <output-file> argument",
  }),
}).transform(({ options, positionals }, ctx) => {
  const inputs = options.input ?? [];
  const regions = options.region ?? [];
  if (inputs.length !== 1) {
    ctx.addIssue({
      code: "custom",
      path: ["options", "input"],
      message: inputs.length === 0
        ? "missing required option --input (-i)"
        : "option --input (-i) may only be given once",
    });
  }
  if (regions.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["options", "region"],
      message: "expected at least one --region (-r) option",
    });
  }
  if (inputs.length !== 1 || regions.length === 0) {
    return z.NEVER;
  }
  return {
    input: inputs[0],
    regions,
    outputFile: positionals[0],
  };
});

const envSchema = z.object({});

export const withinCommand = {
  description: "Keep points that fall inside one or more regions",
  options: {
    input: {
      aliases: ["i"],
      value: "<path>",
      description: "File containing the points",
    },
    region: {
      aliases: ["r"],
      value: "<path[#id]>",
      description: "Region file (repeatable; add #id if it has several)",
    },
  },
  help: `Arguments:
  <output-file>             Output GeoJSON file

Keeps the input's Point and MultiPoint features that fall inside the
union of the selected regions; boundary points count as inside. A
MultiPoint survives only when every one of its points is inside — it is
one feature and is never split — and one with no points at all is
dropped. Features of any other geometry type are left out of the output.

Region files must be GeoJSON FeatureCollections whose features each carry
a unique id; add #id to pick one when a file holds several. Foreign
members of the input collection are kept as entries in a top-level
"sources" array.`,
  argsSchema,
  envSchema,
  async run({ args, signal }) {
    const [subject, regionInputs] = await Promise.all([
      readFeatureCollection(args.input, signal),
      resolveRegionInputs(args.regions, signal),
    ]);
    const pointFeatures: Feature<Point | MultiPoint>[] = [];
    for (const feature of subject.features) {
      if (
        feature.geometry.type === "Point" ||
        feature.geometry.type === "MultiPoint"
      ) {
        pointFeatures.push({
          ...feature,
          geometry: feature.geometry,
        });
      }
    }
    if (pointFeatures.length === 0) {
      throw new CliError(
        `${args.input} has no Point or MultiPoint features`,
      );
    }
    const combinedRegion = regionInputs.regions.length === 1
      ? regionInputs.regions[0]
      : union({
        type: "FeatureCollection",
        features: regionInputs.regions,
      });
    const survivors: Feature<Point | MultiPoint>[] = [];
    if (combinedRegion !== null) {
      for (const feature of pointFeatures) {
        const coordinates = feature.geometry.type === "Point"
          ? [feature.geometry.coordinates]
          : feature.geometry.coordinates;
        // [].every() is vacuously true: an empty MultiPoint lies inside no
        // region and must not survive the filter.
        if (
          coordinates.length > 0 &&
          coordinates.every((point) =>
            booleanPointInPolygon(point, combinedRegion, {
              ignoreBoundary: false,
            })
          )
        ) {
          survivors.push(feature);
        }
      }
    }
    await writeFeatureCollection(
      args.outputFile,
      collectSourceMetadata([subject]),
      survivors,
      signal,
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
