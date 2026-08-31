import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import type { CommandDescriptor } from "@hometool/cli/command";
import {
  collectSourceMetadata,
  type InputFeatureCollection,
  type KeyedPoint,
  refreshKeyedPoints,
  type RegionFeature,
  regionHelp,
  regionOption,
  regionOptionDescriptor,
  requireUniqueFeatureIds,
  resolveRegionInputs,
  writeFeatureCollection,
} from "@hometool/geojson";
import { z } from "zod";
import { writeText } from "@hometool/misc/encoding";
import { integerOption } from "@hometool/misc/options";
import { boundingBoxParams, boundingBoxQuery } from "../lib/bbox.ts";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import {
  fetchSearchPages,
  mergeSearchResults,
  pagesRemain,
} from "../lib/search_api.ts";
import type { ListingSummary } from "../lib/schemas.ts";
import {
  filterOptionDescriptors,
  filterOptionSchemas,
  toSearchFilters,
} from "../lib/search_options.ts";

// 100 per page is what the site's own map view requests.
const MAP_PAGE_SIZE = 100;
const DEFAULT_MAX_PAGES = 30;

const FEATURE_ID_PREFIX = "spareroom:";

// One label for every point this command adds, so a viewer can colour them
// apart from what other tools contribute to the same file.
const POINT_TYPE = "Room";

const argsSchema = z
  .object({
    options: z.strictObject({
      ...filterOptionSchemas,
      region: regionOption("region"),
      "max-pages": integerOption("max-pages", { min: 1 }),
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
    const filters = toSearchFilters(options);
    // Wanted and buddy-up ads describe people who list areas, not
    // coordinates, so there is nothing of theirs to place on a map.
    if (filters.adType !== "offered") {
      ctx.addIssue({
        code: "custom",
        path: ["options", "type"],
        message:
          "search-map only searches --type offered: wanted and buddyup ads carry no coordinates to place",
      });
      return z.NEVER;
    }
    return {
      regions: options.region,
      maxPages: options["max-pages"] ?? DEFAULT_MAX_PAGES,
      filters,
      outputFile: positionals[0],
    };
  });

export function listingToFeature(
  listing: ListingSummary,
): KeyedPoint | undefined {
  const { latitude, longitude, ...rest } = listing;
  if (latitude === undefined || longitude === undefined) {
    return undefined;
  }
  return {
    type: "Feature",
    id: `${FEATURE_ID_PREFIX}${listing.advert_id}`,
    properties: { ...rest, type: POINT_TYPE },
    geometry: {
      type: "Point",
      coordinates: [Number(longitude), Number(latitude)],
    },
  };
}

/**
 * Keeps the listings whose coordinates fall inside any selected region:
 * SpareRoom searched the boxes around the regions, so box-only listings
 * are quietly dropped, and ones without coordinates are counted for the
 * caller to report — they may or may not be inside, nobody can say.
 */
export function withinRegions(
  listings: readonly ListingSummary[],
  regions: readonly RegionFeature[],
): { inside: ListingSummary[]; unplaced: number } {
  const inside: ListingSummary[] = [];
  let unplaced = 0;
  for (const listing of listings) {
    if (listing.latitude === undefined || listing.longitude === undefined) {
      unplaced++;
      continue;
    }
    const point = [Number(listing.longitude), Number(listing.latitude)];
    if (
      regions.some((region) =>
        booleanPointInPolygon(point, region.geometry, { ignoreBoundary: false })
      )
    ) {
      inside.push(listing);
    }
  }
  return { inside, unplaced };
}

export const searchMap = {
  description:
    "Search rooms inside regions of a GeoJSON file and add the results to it as points",
  options: {
    region: regionOptionDescriptor,
    ...filterOptionDescriptors,
    "max-pages": {
      value: "<n>",
      description:
        `Stop after N pages of ${MAP_PAGE_SIZE} per region (default: ${DEFAULT_MAX_PAGES})`,
    },
  },
  help: `Arguments:
  <output-file>            Output GeoJSON file

SpareRoom has no polygon search, so each selected region is searched as
the bounding box around it and the answers are cut back down to the
region: only listings whose coordinates fall inside it are kept. The
results of every region are de-duplicated by advert id and written as
one Point layer over the input file's features.

Point features are keyed ${FEATURE_ID_PREFIX}<advert-id>, so re-running over a
previous output replaces those points wholesale: still-listed rooms are
refreshed and ones that no longer match the search are dropped. Listings
without coordinates are counted on stderr and left out.

Only --type offered is searchable this way; wanted and buddyup ads
describe people, who carry areas rather than coordinates.

${regionHelp} Selected regions are kept in the output.

Every point carries the listing's own metadata unchanged, plus
"type": "${POINT_TYPE}".

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stderr }) {
    const client = clientFromEnv(env, signal);
    const { files, regions } = await resolveRegionInputs(args.regions, signal);
    const collections: InputFeatureCollection[] = files.map(
      ({ collection }) => collection,
    );
    requireUniqueFeatureIds(collections);

    const pages = [];
    let truncatedRegions = 0;
    for (const region of regions) {
      const box = boundingBoxQuery(region.geometry);
      const fetched = await fetchSearchPages(
        client,
        "flatshares",
        { params: { ...boundingBoxParams(box), ...args.filters.params } },
        1,
        args.maxPages,
        MAP_PAGE_SIZE,
      );
      if (pagesRemain(fetched)) {
        truncatedRegions++;
      }
      pages.push(...fetched);
    }
    const found = mergeSearchResults(pages);
    const { inside, unplaced } = withinRegions(found, regions);
    const points = inside.flatMap((listing) => listingToFeature(listing) ?? []);
    const { features, staleRemoved } = refreshKeyedPoints({
      collections,
      idPrefix: FEATURE_ID_PREFIX,
      points,
    });
    await writeFeatureCollection(
      args.outputFile,
      collectSourceMetadata(collections),
      features,
      signal,
    );

    if (truncatedRegions > 0) {
      await writeText(
        stderr,
        `note: ${truncatedRegions} region(s) matched more than --max-pages allows; the map is missing listings (narrow the filters or raise --max-pages)\n`,
      );
    }
    if (unplaced > 0) {
      await writeText(
        stderr,
        `note: ${unplaced} of ${found.length} listings had no coordinates and were left out\n`,
      );
    }
    if (staleRemoved > 0) {
      await writeText(
        stderr,
        `note: ${staleRemoved} point(s) from an earlier run no longer match this search and were removed\n`,
      );
    }
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
