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
import { flagOption, rangedIntegerOption } from "@hometool/misc/options";
import { boundingBoxQueries } from "../lib/bbox.ts";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { fetchBoxSearches } from "../lib/map_search.ts";
import { saveMapSearches } from "../lib/saved_map_search.ts";
import { listSavedSearches } from "../lib/saved_search_api.ts";
import {
  requireNameAvailable,
  savedSearchNameOption,
} from "../lib/saved_search_group.ts";
import { mergeSearchResults } from "../lib/search_api.ts";
import type { ListingSummary } from "../lib/schemas.ts";
import {
  filterOptionDescriptors,
  filterOptionSchemas,
  toSearchFilters,
} from "../lib/search_options.ts";

// 100 per page is what the site's own map view requests.
const MAP_PAGE_SIZE = 100;
const DEFAULT_MAX_BOXES = 8;
const DEFAULT_BOX_COVERAGE = 80;

const FEATURE_ID_PREFIX = "spareroom:";

// A source-qualified label lets viewers distinguish these points from property
// listings contributed by other search tools. SpareRoom's more specific
// vocabulary (accom_type, property_type) still rides along untouched.
const POINT_TYPE = "Property - SpareRoom";

const argsSchema = z
  .object({
    options: z.strictObject({
      ...filterOptionSchemas,
      region: regionOption("region"),
      "max-boxes": rangedIntegerOption("max-boxes", { min: 1, max: 64 }),
      "box-coverage": rangedIntegerOption("box-coverage", {
        min: 1,
        max: 100,
      }),
      "save-as": savedSearchNameOption("save-as"),
      "daily-alerts": flagOption("daily-alerts"),
      "instant-alerts": flagOption("instant-alerts"),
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
    if (
      options["save-as"] === undefined &&
      (options["daily-alerts"] !== undefined ||
        options["instant-alerts"] !== undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "save-as"],
        message: "--daily-alerts and --instant-alerts require --save-as",
      });
      return z.NEVER;
    }
    return {
      regions: options.region,
      maxBoxes: options["max-boxes"] ?? DEFAULT_MAX_BOXES,
      boxCoverage: options["box-coverage"] ?? DEFAULT_BOX_COVERAGE,
      saveAs: options["save-as"],
      alerts: {
        daily: options["daily-alerts"] ?? false,
        instant: options["instant-alerts"] ?? false,
      },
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

async function reportCounts(
  stderr: WritableStreamDefaultWriter<Uint8Array>,
  counts: {
    found: number;
    unplaced: number;
    staleRemoved: number;
  },
): Promise<void> {
  if (counts.unplaced > 0) {
    await writeText(
      stderr,
      `note: ${counts.unplaced} of ${counts.found} listings had no coordinates and were left out\n`,
    );
  }
  if (counts.staleRemoved > 0) {
    await writeText(
      stderr,
      `note: ${counts.staleRemoved} point(s) from an earlier run no longer match this search and were removed\n`,
    );
  }
}

export const searchMap = {
  description:
    "Search rooms inside regions of a GeoJSON file and add the results to it as points",
  options: {
    region: regionOptionDescriptor,
    ...filterOptionDescriptors,
    "max-boxes": {
      value: "<n>",
      description:
        `Use at most N bounding-box searches per region (1-64, default: ${DEFAULT_MAX_BOXES})`,
    },
    "box-coverage": {
      value: "<percent>",
      description:
        `Stop splitting when boxes are this full of region (default: ${DEFAULT_BOX_COVERAGE})`,
    },
    "save-as": {
      value: "<name>",
      description: "Also save the generated box searches on SpareRoom",
    },
    "daily-alerts": {
      value: "[true|false]",
      description: "Receive daily alerts for every saved box (default: false)",
    },
    "instant-alerts": {
      value: "[true|false]",
      description:
        "Receive instant alerts for every saved box (default: false)",
    },
  },
  help: `Arguments:
  <output-file>            Output GeoJSON file

SpareRoom has no polygon search, so each selected region is adaptively
covered by bounding boxes and the answers are cut back down to the region:
only listings whose coordinates fall inside it are kept. Wasteful boxes
are bisected until --box-coverage percent of their combined area is inside
the region or --max-boxes would be exceeded. This separates disjoint parts
and tightens around irregular edges without allowing an unbounded number
of searches. The results are de-duplicated by advert id and written as one
Point layer over the input file's features. Every box is read through its
last results page; a successful run is never silently truncated.

--max-boxes is a hard per-region ceiling; --box-coverage is the desired
efficiency. If the ceiling is reached first, the boxes remain wider and more
outside listings are discarded, but the whole selected region stays covered.

Point features are keyed ${FEATURE_ID_PREFIX}<advert-id>, so re-running over a
previous output replaces those points wholesale: still-listed rooms are
refreshed and ones that no longer match the search are dropped. Listings
without coordinates are counted on stderr and left out.

Only --type offered is searchable this way; wanted and buddyup ads
describe people, who carry areas rather than coordinates.

${regionHelp} Selected regions are kept in the output.

Every point carries the listing's own metadata unchanged, plus
"type": "${POINT_TYPE}".

--save-as stores each generated box as a SpareRoom saved search after the
map file is safely written. One box uses <name>; several use <name>/1,
<name>/2, ... and saved-search-list and saved-search-delete treat the parts
as one logical search. SpareRoom's website still displays the physical
parts. Alerts are off unless --daily-alerts or --instant-alerts is given.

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

    const boxes = regions.flatMap((region) =>
      boundingBoxQueries(region.geometry, {
        maxBoxes: args.maxBoxes,
        targetCoverage: args.boxCoverage / 100,
      })
    );
    if (args.saveAs !== undefined) {
      requireNameAvailable(await listSavedSearches(client), args.saveAs);
    }

    const pages = await fetchBoxSearches(
      client,
      boxes,
      args.filters.params,
      MAP_PAGE_SIZE,
    );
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

    if (args.saveAs !== undefined) {
      await saveMapSearches(
        client,
        args.saveAs,
        boxes,
        pages,
        args.filters.params,
        args.alerts,
      );
    }
    await reportCounts(stderr, {
      found: found.length,
      unplaced,
      staleRemoved,
    });
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
