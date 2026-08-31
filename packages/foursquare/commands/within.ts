import type { CommandDescriptor } from "@hometool/cli/command";
import { CliError, EXIT_USAGE } from "@hometool/cli/error";
import {
  collectSourceMetadata,
  type KeyedPoint,
  refreshKeyedPoints,
  regionHelp,
  regionOption,
  regionOptionDescriptor,
  requireUniqueFeatureIds,
  resolveRegionInputs,
  writeFeatureCollection,
} from "@hometool/geojson";
import type { MultiPolygon, Polygon } from "geojson";
import { z } from "zod";
import { writeJson, writeText } from "@hometool/misc/encoding";
import { envHelp, envSchema, exitCodesHelp } from "../lib/env.ts";
import {
  hasAnyCategory,
  type PlaceRecord,
  type PlacesIndex,
  pointsInBox,
  readRecord,
} from "../lib/index_format.ts";
import { loadIndex } from "../lib/load_index.ts";
import { toDegrees } from "../lib/grid.ts";
import { matchesCategory, topLevelCategory } from "../lib/category.ts";
import { commaListOption, stringOption } from "@hometool/misc/options";
import { contains, preparePolygon } from "../lib/polygon.ts";

const FEATURE_ID_PREFIX = "fsq:";

const argsSchema = z
  .object({
    options: z.strictObject({
      region: regionOption("region"),
      category: commaListOption("category"),
      index: stringOption("index"),
    }),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <output-file> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => {
    if (options.region.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "region"],
        message: "expected at least one --region (-r) option",
      });
      return z.NEVER;
    }
    return {
      regions: options.region,
      categories: options.category,
      index: options.index,
      outputFile: positionals[0],
    };
  });

/**
 * The category ids a `--category` filter selects, or undefined for no filter
 * at all. Matching happens once here rather than per candidate place.
 */
export function matchingCategoryIds(
  index: PlacesIndex,
  queries: readonly string[],
): Set<number> | undefined {
  if (queries.length === 0) {
    return undefined;
  }
  const ids = new Set(
    index.categories.flatMap((label, id) =>
      queries.some((query) => matchesCategory(label, query)) ? [id] : []
    ),
  );
  if (ids.size === 0) {
    throw new CliError(
      `no category in the index matches ${
        queries.join(", ")
      } — run 'foursquare categories' to see the vocabulary`,
      { exitCode: EXIT_USAGE },
    );
  }
  return ids;
}

/**
 * Every indexed place inside any of the regions. The bounding box picks whole
 * cells out of the index and each candidate is then tested against the polygon
 * itself, so `candidates` counts the places looked at to find these.
 */
export function placesWithin(
  index: PlacesIndex,
  geometries: readonly (Polygon | MultiPolygon)[],
  wantedCategoryIds: ReadonlySet<number> | undefined,
): { candidates: number; places: PlaceRecord[] } {
  let candidates = 0;
  // by id, because regions may overlap and a place inside two of them is
  // still one place — and one feature in the output
  const places = new Map<string, PlaceRecord>();
  for (const geometry of geometries) {
    const polygon = preparePolygon(geometry);
    for (const span of pointsInBox(index, polygon.box)) {
      for (let i = span.start; i < span.end; i++) {
        candidates++;
        if (
          wantedCategoryIds !== undefined &&
          !hasAnyCategory(index, i, wantedCategoryIds)
        ) {
          continue;
        }
        if (
          !contains(
            polygon,
            toDegrees(index.longitudes[i]),
            toDegrees(index.latitudes[i]),
          )
        ) {
          continue;
        }
        const place = readRecord(index, i);
        places.set(place.id, place);
      }
    }
  }
  return { candidates, places: [...places.values()] };
}

function placeToFeature(place: PlaceRecord): KeyedPoint {
  const type = topLevelCategory(place.categories);
  const { id: _id, latitude: _latitude, longitude: _longitude, ...rest } =
    place;
  return {
    type: "Feature",
    id: `${FEATURE_ID_PREFIX}${place.id}`,
    properties: { ...(type === undefined ? {} : { type }), ...rest },
    geometry: { type: "Point", coordinates: [place.longitude, place.latitude] },
  };
}

export const within = {
  description: "Find the places inside a region and add them to it as points",
  options: {
    region: regionOptionDescriptor,
    category: {
      value: "<category-path>",
      description:
        "Keep only places under this point in the category hierarchy (repeatable)",
    },
    index: {
      value: "<file>",
      description: "Read the index from here instead of the default location",
    },
  },
  help: `Arguments:
  <output-file>            Output GeoJSON file

Reads the index built by 'foursquare build' — never the parquet — so a query
costs no download and no rebuild. The region's bounding box selects whole
grid cells out of the index, then each candidate is tested against the
polygon itself, so the work is proportional to the places near the region
rather than to the size of the dataset.

Writes every feature of the input files plus one Point per place, keyed
${FEATURE_ID_PREFIX}<fsq_place_id>. Re-running over a previous output
replaces those points wholesale: places still in the index and the
filter are refreshed, and ones that no longer match are dropped.

${regionHelp}

--category names a place in Foursquare's hierarchy, and how much of the
path you give decides how coarse the filter is:

  --category "Dining and Drinking"        the whole branch
  --category "Dining and Drinking > Bar"  that subtree
  --category "Bar"                        any level named exactly Bar

Segments are matched whole and case-insensitively, so "Bar" never means
Barbershop and "Park" never means Parking. Repeat the option to widen the
match; 'foursquare categories' lists every label the index holds.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout, stderr }) {
    const { indexPath, index } = await loadIndex(args.index, env);
    const { files, regions } = await resolveRegionInputs(args.regions, signal);
    const collections = files.map(({ collection }) => collection);
    requireUniqueFeatureIds(collections);

    const { candidates, places } = placesWithin(
      index,
      regions.map((region) => region.geometry),
      matchingCategoryIds(index, args.categories),
    );
    const { features, staleRemoved } = refreshKeyedPoints({
      collections,
      idPrefix: FEATURE_ID_PREFIX,
      points: places.map(placeToFeature),
    });
    if (staleRemoved > 0) {
      await writeText(
        stderr,
        `note: ${staleRemoved} point(s) from an earlier run no longer match and were removed\n`,
      );
    }
    await writeFeatureCollection(
      args.outputFile,
      collectSourceMetadata(collections),
      features,
      signal,
    );
    await writeJson(stdout, {
      index: indexPath,
      indexed: index.count,
      candidates,
      places: places.length,
      regions: regions.length,
      outputFile: args.outputFile,
    });
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
