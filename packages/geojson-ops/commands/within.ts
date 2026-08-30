import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import union from "@turf/union";
import type { CommandDescriptor } from "@hometool/cli/command";
import type { Feature, FeatureCollection, MultiPoint, Point } from "geojson";
import { z } from "zod";
import {
  readFeatureCollection,
  regionSelectionSchema,
  resolveRegionInputs,
} from "@hometool/geojson";

const encoder = new TextEncoder();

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
  <output-file>             Output GeoJSON file`,
  argsSchema,
  envSchema,
  async run({ args, signal, stderr }) {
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
      await stderr.write(
        encoder.encode(
          `error: ${args.input} has no Point or MultiPoint features\n`,
        ),
      );
      return 1;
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
        if (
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
    const {
      type: _subjectType,
      features: _subjectFeatures,
      ...subjectMetadata
    } = subject;
    const output: FeatureCollection<Point | MultiPoint> = {
      ...(Object.keys(subjectMetadata).length === 0
        ? {}
        : { sources: [subjectMetadata] }),
      type: "FeatureCollection",
      features: survivors,
    };
    await Deno.writeTextFile(
      args.outputFile,
      JSON.stringify(output, null, 2) + "\n",
      { signal },
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
