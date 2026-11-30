import { realpath } from "node:fs/promises";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import booleanWithin from "@turf/boolean-within";
import union from "@turf/union";
import type { CommandDescriptor } from "@hometool/cli/command";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import { z } from "zod";
import { CliError, EXIT_USAGE } from "@hometool/cli/error";
import {
  collectSourceMetadata,
  readFeatureCollection,
  regionHelp,
  requiredRegionOption,
  resolveRegionInputs,
  writeFeatureCollection,
} from "@hometool/geojson";
import { repeatableOption, stringOption } from "@hometool/misc/options";
import { envSchema, exitCodesHelp } from "../lib/env.ts";
import {
  describeFeatureType,
  type FeatureType,
  isPointFeature,
  isRegionFeature,
  type PointFeature,
  readFeatureType,
  type SelectableFeature,
  type SelectableKind,
  selectableKind,
} from "../lib/features.ts";

const inputOption = stringOption("input").pipe(
  z.string({
    error: "missing required option --input",
  }),
);

const regionsOption = requiredRegionOption("region", "r");

interface IncludeSelector {
  kind: SelectableKind;
  type: FeatureType;
}

const includeSelector = z.string().transform((raw, ctx): IncludeSelector => {
  const separator = raw.indexOf(":");
  const prefix = separator === -1 ? raw.trim() : raw.slice(0, separator).trim();
  const label = separator === -1 ? "" : raw.slice(separator + 1).trim();
  if (prefix !== "point" && prefix !== "region") {
    ctx.addIssue({
      code: "custom",
      message: 'option --include must start with "point:" or "region:"',
    });
    return z.NEVER;
  }
  if (label.length === 0) {
    ctx.addIssue({
      code: "custom",
      message: `option --include ${prefix}: must name a type`,
    });
    return z.NEVER;
  }
  return {
    kind: prefix,
    type: label === "undefined" ? undefined : label,
  };
});

function selectorKey({ kind, type }: IncludeSelector): string {
  return `${kind}\0${type ?? "\0"}`;
}

function describeSelector({ kind, type }: IncludeSelector): string {
  return `${kind}:${describeFeatureType(type)}`;
}

const includesOption = repeatableOption("include").pipe(
  z
    .array(includeSelector)
    .min(1, {
      error: "expected at least one --include (-i) option",
    })
    .superRefine((selectors, ctx) => {
      const seen = new Set<string>();
      selectors.forEach((selector, index) => {
        const key = selectorKey(selector);
        if (seen.has(key)) {
          ctx.addIssue({
            code: "custom",
            path: [index],
            message: `include selector ${describeSelector(selector)} is repeated`,
          });
        }
        seen.add(key);
      });
    }),
);

const argsSchema = z
  .object({
    options: z.strictObject({
      input: inputOption,
      region: regionsOption,
      include: includesOption,
    }),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <output-file> argument",
    }),
  })
  .transform(({ options, positionals }) => ({
    input: options.input,
    regions: options.region,
    includes: options.include,
    outputFile: positionals[0],
  }));

function matchesSelector(
  feature: SelectableFeature,
  selectors: ReadonlySet<string>,
): boolean {
  const kind = selectableKind(feature);
  return (
    kind !== undefined &&
    selectors.has(
      selectorKey({
        kind,
        type: readFeatureType(feature),
      }),
    )
  );
}

function pointIsInside(
  feature: PointFeature,
  boundary: Feature<Polygon | MultiPolygon>,
): boolean {
  const points =
    feature.geometry.type === "Point"
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates;
  // A MultiPoint is one feature and is never split. An empty one is within
  // no area, despite Array.every's vacuous answer.
  return (
    points.length > 0 &&
    points.every((point) =>
      booleanPointInPolygon(point, boundary, { ignoreBoundary: false }),
    )
  );
}

function isInside(
  feature: SelectableFeature,
  boundary: Feature<Polygon | MultiPolygon>,
): boolean {
  if (isPointFeature(feature)) {
    return pointIsInside(feature, boundary);
  }
  return booleanWithin(feature, boundary);
}

function candidateTypes(
  features: readonly SelectableFeature[],
  kind: SelectableKind,
): string {
  const types = new Set(
    features
      .filter((feature) => selectableKind(feature) === kind)
      .map((feature) => describeFeatureType(readFeatureType(feature))),
  );
  return types.size === 0
    ? "none"
    : [...types]
        .sort()
        .map((type) => JSON.stringify(type))
        .join(", ");
}

function requireKnownSelectors(
  features: readonly SelectableFeature[],
  includes: readonly IncludeSelector[],
): void {
  const present = new Set(
    features.map((feature) => {
      const kind = selectableKind(feature);
      if (kind === undefined) throw new Error("expected a selectable feature");
      return selectorKey({ kind, type: readFeatureType(feature) });
    }),
  );
  for (const selector of includes) {
    if (!present.has(selectorKey(selector))) {
      throw new CliError(
        `unknown include selector ${JSON.stringify(
          describeSelector(selector),
        )} ` +
          `(candidate ${selector.kind} types: ${candidateTypes(
            features,
            selector.kind,
          )})`,
        { exitCode: EXIT_USAGE },
      );
    }
  }
}

export const withinCommand = {
  description: "Keep selected points and regions inside boundary regions",
  options: {
    input: {
      value: "<path>",
      description: "File containing the features to filter",
    },
    region: {
      aliases: ["r"],
      value: "<path[#id]>",
      description: "Boundary region (repeatable; add #id if needed)",
    },
    include: {
      aliases: ["i"],
      value: "<point|region>:<type>",
      description: "Feature type to test and keep (repeatable)",
    },
  },
  help: `Arguments:
  <output-file>             Output GeoJSON file

Filters selected features from --input against the union of the boundary
regions. --region may refer to the input itself or to other files; selecting a
region as a boundary does not by itself copy that feature into the output.

--include point:<type> selects Point and MultiPoint features, while
--include region:<type> selects Polygon and MultiPolygon features. It may be
repeated, and "undefined" selects features whose properties.type is missing,
non-string or blank. Labels are exact after surrounding whitespace is trimmed,
may contain commas or colons, and every requested selector must exist in the
input.

Points on a region boundary count as inside. A MultiPoint survives only
when every coordinate is inside. A region survives only when its complete area
is inside the combined boundary; touching the boundary is allowed, partial
overlap is not, and features are never clipped or split. Other geometry types
are left out of the output.

${regionHelp}

Foreign members of the input and region files are kept as entries in a
top-level "sources" array. A file serving both roles is listed only once.

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, signal }) {
    const [subject, regionInputs] = await Promise.all([
      readFeatureCollection(args.input, signal),
      resolveRegionInputs(args.regions, signal),
    ]);
    const selectable = subject.features.filter(
      (feature) => isPointFeature(feature) || isRegionFeature(feature),
    );
    requireKnownSelectors(selectable, args.includes);

    const combinedBoundary =
      regionInputs.regions.length === 1
        ? regionInputs.regions[0]
        : union({
            type: "FeatureCollection",
            features: regionInputs.regions,
          });
    if (combinedBoundary === null) {
      throw new CliError("the selected regions produced no combined area");
    }
    const selected = new Set(args.includes.map(selectorKey));
    const kept = selectable.filter(
      (feature) =>
        matchesSelector(feature, selected) &&
        isInside(feature, combinedBoundary),
    );

    const [subjectPath, ...regionPaths] = await Promise.all(
      [args.input, ...args.regions.map(({ path }) => path)].map((path) =>
        realpath(path).catch(() => path),
      ),
    );
    const regionCollections = regionInputs.files.map(
      ({ collection }) => collection,
    );
    const sources = collectSourceMetadata(
      regionPaths.includes(subjectPath)
        ? regionCollections
        : [subject, ...regionCollections],
    );
    await writeFeatureCollection(args.outputFile, sources, kept, signal);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
