import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import union from "@turf/union";
import type { CommandDescriptor } from "@hometool/cli/command";
import type {
  Feature,
  MultiPoint,
  MultiPolygon,
  Point,
  Polygon,
} from "geojson";
import { z } from "zod";
import { CliError } from "@hometool/cli/error";
import {
  collectSourceMetadata,
  type InputFeature,
  readFeatureCollection,
  regionHelp,
  regionOption,
  regionOptionDescriptor,
  resolveRegionInputs,
  writeFeatureCollection,
} from "@hometool/geojson";
import { writeJson } from "@hometool/misc/encoding";
import { stringOption } from "@hometool/misc/options";
import { envSchema, exitCodesHelp } from "../lib/env.ts";

const argsSchema = z.object({
  options: z.strictObject({
    input: stringOption("input"),
    region: regionOption("region"),
  }),
  positionals: z.tuple([z.string()], {
    error: "expected exactly one <output-file> argument",
  }),
}).transform(({ options, positionals }, ctx) => {
  if (options.input === undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["options", "input"],
      message: "missing required option --input (-i)",
    });
  }
  if (options.region.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["options", "region"],
      message: "expected at least one --region (-r) option",
    });
  }
  if (options.input === undefined || options.region.length === 0) {
    return z.NEVER;
  }
  return {
    input: options.input,
    regions: options.region,
    outputFile: positionals[0],
  };
});

type PointFeature =
  & Feature<Point | MultiPoint>
  & { id: InputFeature["id"] }
  & Record<string, unknown>;

function isPointFeature(feature: InputFeature): feature is PointFeature {
  return feature.geometry.type === "Point" ||
    feature.geometry.type === "MultiPoint";
}

function isInside(
  feature: PointFeature,
  region: Feature<Polygon | MultiPolygon>,
): boolean {
  const points = feature.geometry.type === "Point"
    ? [feature.geometry.coordinates]
    : feature.geometry.coordinates;
  // [].every() is vacuously true: an empty MultiPoint lies inside no region
  // and must not survive the filter.
  return points.length > 0 &&
    points.every((point) =>
      booleanPointInPolygon(point, region, { ignoreBoundary: false })
    );
}

export const withinCommand = {
  description: "Keep points that fall inside one or more regions",
  options: {
    input: {
      aliases: ["i"],
      value: "<path>",
      description: "File containing the points",
    },
    region: regionOptionDescriptor,
  },
  help: `Arguments:
  <output-file>             Output GeoJSON file

Keeps the input's Point and MultiPoint features that fall inside the
union of the selected regions; boundary points count as inside. A
MultiPoint survives only when every one of its points is inside — it is
one feature and is never split — and one with no points at all is
dropped. Features of any other geometry type are left out of the output.

${regionHelp}

Foreign members of the points file and of the region files alike are kept
as entries in a top-level "sources" array, so the output can say which
regions produced it.

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, signal, stdout }) {
    const [subject, regionInputs] = await Promise.all([
      readFeatureCollection(args.input, signal),
      resolveRegionInputs(args.regions, signal),
    ]);
    const pointFeatures = subject.features.filter(isPointFeature);
    if (pointFeatures.length === 0) {
      throw new CliError(`${args.input} has no Point or MultiPoint features`);
    }
    const combinedRegion = regionInputs.regions.length === 1
      ? regionInputs.regions[0]
      : union({
        type: "FeatureCollection",
        features: regionInputs.regions,
      });
    // A null union leaves nothing to test the points against, and filtering
    // by nothing would drop every one of them at exit 0.
    if (combinedRegion === null) {
      throw new CliError("the selected regions produced no combined area");
    }
    const kept = pointFeatures.filter((feature) =>
      isInside(feature, combinedRegion)
    );
    // The output came from the points file and from every region it was
    // filtered by, so all of them are named as sources. The points file is
    // often a region file as well — this workspace's map files keep regions
    // and points side by side — and reading it twice must not list its
    // foreign members twice. Every path here has just been read from, so one
    // that will not canonicalise is compared as it was given.
    const [subjectPath, ...regionPaths] = await Promise.all(
      [args.input, ...args.regions.map(({ path }) => path)].map((path) =>
        Deno.realPath(path).catch(() => path)
      ),
    );
    const regionCollections = regionInputs.files.map(({ collection }) =>
      collection
    );
    const sources = collectSourceMetadata(
      regionPaths.includes(subjectPath)
        ? regionCollections
        : [subject, ...regionCollections],
    );
    await writeFeatureCollection(args.outputFile, sources, kept, signal);
    await writeJson(stdout, {
      pointFeatures: pointFeatures.length,
      kept: kept.length,
      dropped: pointFeatures.length - kept.length,
      outputFile: args.outputFile,
    });
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
