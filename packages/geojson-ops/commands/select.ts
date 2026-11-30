import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { CliError, EXIT_USAGE } from "@hometool/cli/error";
import {
  collectSourceMetadata,
  readFeatureCollection,
  writeFeatureCollection,
} from "@hometool/geojson";
import { repeatableOption, stringOption } from "@hometool/misc/options";
import { envSchema, exitCodesHelp } from "../lib/env.ts";
import {
  describeFeatureType,
  type FeatureType,
  isPointFeature,
  isRegionFeature,
  readFeatureType,
} from "../lib/features.ts";

const inputOption = stringOption("input").pipe(
  z.string({
    error: "missing required option --input (-i)",
  }),
);

function uniqueValues<Output>(name: string, schema: z.ZodType<Output, string>) {
  return repeatableOption(name).pipe(
    z.array(schema).superRefine((values, ctx) => {
      const seen = new Set<string>();
      values.forEach((value, index) => {
        const key = String(value);
        if (seen.has(key)) {
          ctx.addIssue({
            code: "custom",
            path: [index],
            message: `option --${name} repeats ${JSON.stringify(key)}`,
          });
        }
        seen.add(key);
      });
    }),
  );
}

const regionIdsOption = uniqueValues(
  "region-id",
  z.string().trim().min(1, {
    error: "option --region-id must not be blank",
  }),
);

const pointType = z
  .string()
  .trim()
  .min(1, {
    error: "option --point-type must not be blank",
  })
  .transform((type): FeatureType => (type === "undefined" ? undefined : type));

const pointTypesOption = uniqueValues("point-type", pointType);

const argsSchema = z
  .object({
    options: z
      .strictObject({
        input: inputOption,
        "region-id": regionIdsOption,
        "point-type": pointTypesOption,
      })
      .superRefine((options, ctx) => {
        if (
          options["region-id"].length === 0 &&
          options["point-type"].length === 0
        ) {
          ctx.addIssue({
            code: "custom",
            message:
              "expected at least one --region-id (-r) or --point-type (-t) option",
          });
        }
      }),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <output-file> argument",
    }),
  })
  .transform(({ options, positionals }) => ({
    input: options.input,
    regionIds: options["region-id"],
    pointTypes: options["point-type"],
    outputFile: positionals[0],
  }));

function candidateList(values: Iterable<string>): string {
  const candidates = [...new Set(values)];
  return candidates.length === 0
    ? "none"
    : candidates.map((value) => JSON.stringify(value)).join(", ");
}

export const selectCommand = {
  description: "Keep explicitly selected regions and point types from one map",
  options: {
    input: {
      aliases: ["i"],
      value: "<path>",
      description: "Map file to reduce",
    },
    "region-id": {
      aliases: ["r"],
      value: "<id>",
      description: "Region feature to keep (repeatable)",
    },
    "point-type": {
      aliases: ["t"],
      value: "<type>",
      description: "Point type to keep (repeatable)",
    },
  },
  help: `Arguments:
  <output-file>             Output GeoJSON file

Builds a non-spatial selection from --input. --region-id keeps one Polygon or
MultiPolygon by feature id, and --point-type keeps every Point or MultiPoint
whose properties.type matches exactly after surrounding whitespace is trimmed.
Either option may be repeated and at least one selection is required.

The reserved point type "undefined" selects points whose properties.type is
missing, non-string or blank. Omitting --region-id keeps no regions; omitting
--point-type keeps no points. Unknown and duplicate selections are errors, all
other features are stripped, and retained features stay unchanged and in their
original order. No containment test is performed.

Foreign members of the input collection are kept as entries in a top-level
"sources" array.

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, signal }) {
    const subject = await readFeatureCollection(args.input, signal);
    const regions = subject.features.filter(isRegionFeature);
    const points = subject.features.filter(isPointFeature);

    const requestedRegions = new Set(args.regionIds);
    for (const id of requestedRegions) {
      const feature = subject.features.find(
        (feature) => String(feature.id) === id,
      );
      if (feature !== undefined && !isRegionFeature(feature)) {
        throw new CliError(
          `feature ${JSON.stringify(
            id,
          )} is a ${feature.geometry.type}, not a region`,
          { exitCode: EXIT_USAGE },
        );
      }
      if (feature === undefined) {
        throw new CliError(
          `unknown region id ${JSON.stringify(id)} (candidates: ${candidateList(
            regions.map(({ id }) => String(id)),
          )})`,
          { exitCode: EXIT_USAGE },
        );
      }
    }

    const availablePointTypes = new Set(points.map(readFeatureType));
    for (const type of args.pointTypes) {
      if (!availablePointTypes.has(type)) {
        throw new CliError(
          `unknown point type ${JSON.stringify(describeFeatureType(type))} ` +
            `(candidates: ${candidateList(
              [...availablePointTypes].map(describeFeatureType),
            )})`,
          { exitCode: EXIT_USAGE },
        );
      }
    }

    const requestedPointTypes = new Set(args.pointTypes);
    const kept = subject.features.filter(
      (feature) =>
        (isRegionFeature(feature) &&
          requestedRegions.has(String(feature.id))) ||
        (isPointFeature(feature) &&
          requestedPointTypes.has(readFeatureType(feature))),
    );
    const sources = collectSourceMetadata([subject]);
    await writeFeatureCollection(args.outputFile, sources, kept, signal);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
