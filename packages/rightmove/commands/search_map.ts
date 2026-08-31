import type { CommandDescriptor } from "@hometool/cli/command";
import {
  collectSourceMetadata,
  type InputFeatureCollection,
  type KeyedPoint,
  refreshKeyedPoints,
  regionHelp,
  regionOption,
  regionOptionDescriptor,
  requireUniqueFeatureIds,
  resolveRegionInputs,
  writeFeatureCollection,
} from "@hometool/geojson";
import { z } from "zod";
import { writeJson, writeText } from "@hometool/misc/encoding";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { integerOption } from "@hometool/misc/options";
import {
  perimeterToPolylines,
  userDefinedAreaIdentifier,
} from "../lib/perimeter.ts";
import {
  mergeSearchResults,
  SEARCH_PAGE_SIZE,
  searchAllAreas,
} from "../lib/property_search_api.ts";
import {
  createSavedPerimeter,
  listSavedPerimeters,
  perimeterNameOption,
  requireNameAvailable,
} from "../lib/saved_perimeter.ts";
import type { ListingSummary } from "../lib/schemas.ts";
import {
  filterOptionDescriptors,
  filterOptionSchemas,
  parseChannelOptions,
  toSearchFilters,
} from "../lib/search_options.ts";

// Rightmove stops serving results past 1000 listings, which is 42 pages.
const DEFAULT_MAX_PAGES = 42;

const FEATURE_ID_PREFIX = "rightmove:";

// What these points are, for viewers that colour by kind. One label for the
// whole command: a listing's own vocabulary (propertySubType, channel) already
// rides along untouched in the properties, and splitting on it here would only
// tell a map that Rightmove points differ from each other, when what a map
// needs to say is that they differ from everything else on it.
const POINT_TYPE = "Property";

const argsSchema = z
  .object({
    options: z.strictObject({
      ...filterOptionSchemas,
      region: regionOption("region"),
      "save-as": perimeterNameOption("save-as"),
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
    const channelOptions = parseChannelOptions(options, ctx);
    if (channelOptions === undefined) {
      return z.NEVER;
    }
    return {
      regions: options.region,
      saveAs: options["save-as"],
      maxPages: options["max-pages"] ?? DEFAULT_MAX_PAGES,
      filters: toSearchFilters(options, channelOptions),
      outputFile: positionals[0],
    };
  });

export function listingToFeature(
  listing: ListingSummary,
): KeyedPoint | undefined {
  if (listing.location === null || listing.location === undefined) {
    return undefined;
  }
  const { location, ...rest } = listing;
  return {
    type: "Feature",
    id: `${FEATURE_ID_PREFIX}${listing.id}`,
    properties: { ...rest, type: POINT_TYPE },
    geometry: {
      type: "Point",
      coordinates: [location.longitude, location.latitude],
    },
  };
}

async function reportCounts(
  stderr: WritableStreamDefaultWriter<Uint8Array>,
  counts: { found: number; placed: number; staleRemoved: number },
): Promise<void> {
  if (counts.placed < counts.found) {
    await writeText(
      stderr,
      `note: ${
        counts.found - counts.placed
      } of ${counts.found} listings had no coordinates and were left out\n`,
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
    "Search inside regions of a GeoJSON file and add the results to it as points",
  options: {
    region: regionOptionDescriptor,
    ...filterOptionDescriptors,
    "save-as": {
      value: "<name>",
      description: "Also store the searched regions as a saved perimeter",
    },
    "max-pages": {
      value: "<n>",
      description:
        `Stop after N pages per polygon (default: ${DEFAULT_MAX_PAGES})`,
    },
  },
  help: `Arguments:
  <output-file>            Output GeoJSON file

Searches every selected region, walks the pagination to the end and
de-duplicates by listing id, then writes a FeatureCollection holding
every feature of the input files plus one Point per listing. Point
features are keyed ${FEATURE_ID_PREFIX}<listing-id>, so re-running over a
previous output replaces those points wholesale: still-listed properties
are refreshed and ones that no longer match the search are dropped.
Listings Rightmove returns without coordinates are counted on stderr and
left out, since they cannot be placed.

${regionHelp} Selected regions are kept in the output.

Every point carries the listing's own metadata unchanged, plus
"type": "${POINT_TYPE}". That label is all a viewer needs to colour and
group these points apart from the points other tools contribute to the
same file; how it is drawn is the viewer's business, not this command's.

Pages hold ${SEARCH_PAGE_SIZE} listings per polygon, and Rightmove stops
serving a search past 1000 listings — narrow the filters rather than
raising --max-pages if you hit that.

--save-as additionally stores the regions as a named saved perimeter,
reusable via search --location saved-perimeter:<name>. The name is
checked before the search and the perimeter is stored after the output
file is written, so a search that fails leaves nothing behind on your
account, and one that succeeds is never thrown away. Without it the
search writes nothing to your account.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout, stderr }) {
    const client = clientFromEnv(env, signal);
    const { files, regions } = await resolveRegionInputs(args.regions, signal);
    const collections: InputFeatureCollection[] = files.map(
      ({ collection }) => collection,
    );
    requireUniqueFeatureIds(collections);
    const polylines = regions.flatMap((region) =>
      perimeterToPolylines(region.geometry)
    );
    if (args.saveAs !== undefined) {
      // A taken name is a usage error: catch it now rather than after a
      // search that can take dozens of requests.
      requireNameAvailable(await listSavedPerimeters(client), args.saveAs);
    }

    const { pages, resultCount } = await searchAllAreas(
      client,
      polylines.map(userDefinedAreaIdentifier),
      1,
      args.maxPages,
      args.filters,
    );
    // de-duplicates across pages and across overlapping polygons at once
    const found = mergeSearchResults(pages);
    const points = found.flatMap((listing) => listingToFeature(listing) ?? []);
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

    // The account write goes last: the search is the expensive part, so it is
    // safely on disk before anything else can fail.
    if (args.saveAs !== undefined) {
      await createSavedPerimeter(client, args.saveAs, polylines);
    }
    await reportCounts(stderr, {
      found: found.length,
      placed: points.length,
      staleRemoved,
    });
    await writeJson(stdout, {
      resultCount,
      channel: args.filters.channel,
      polygons: polylines.length,
      listings: found.length,
      points: points.length,
      savedPerimeter: args.saveAs,
      outputFile: args.outputFile,
    });
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
