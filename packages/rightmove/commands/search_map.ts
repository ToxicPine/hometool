import type { CommandDescriptor } from "@hometool/cli/command";
import {
  type InputFeature,
  regionSelectionSchema,
  resolveRegionInputs,
} from "@hometool/geojson";
import type { Feature, FeatureCollection, Geometry, Point } from "geojson";
import { z } from "zod";
import { encoder, writeJson } from "@hometool/misc/encoding";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { integerOption, stringOption } from "@hometool/misc/options";
import {
  perimeterToPolylines,
  userDefinedAreaIdentifier,
} from "../lib/perimeter.ts";
import {
  fetchSearchPages,
  mergeSearchResults,
  SEARCH_PAGE_SIZE,
} from "../lib/property_search_api.ts";
import {
  createSavedPerimeter,
  findSavedPerimeter,
  listSavedPerimeters,
  perimeterNameSchema,
} from "../lib/saved_perimeter.ts";
import type { ListingSummary, SearchResponse } from "../lib/schemas.ts";
import {
  channels,
  filterOptionDescriptors,
  filterOptionSchemas,
  parseChannelFilters,
  regionOptionDescriptor,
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
      region: z.array(regionSelectionSchema).optional(),
      "save-as": stringOption("save-as"),
      "max-pages": integerOption("max-pages"),
    }),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <output-file> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => {
    const regions = options.region ?? [];
    if (regions.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "region"],
        message: "expected at least one --region (-r) option",
      });
      return z.NEVER;
    }
    const maxPages = options["max-pages"] ?? DEFAULT_MAX_PAGES;
    if (maxPages < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "max-pages"],
        message: "option --max-pages must be at least 1",
      });
      return z.NEVER;
    }
    let saveAs: string | undefined;
    if (options["save-as"] !== undefined) {
      const name = perimeterNameSchema("save-as").safeParse(options["save-as"]);
      if (!name.success) {
        ctx.addIssue({
          code: "custom",
          path: ["options", "save-as"],
          message: name.error.issues[0]?.message ?? "invalid --save-as",
        });
        return z.NEVER;
      }
      saveAs = name.data;
    }
    const channelFilters = parseChannelFilters(options);
    if (!channelFilters.success) {
      for (const issue of channelFilters.error.issues) {
        ctx.addIssue({
          code: "custom",
          path: ["options", ...issue.path.map(String)],
          message: issue.message,
        });
      }
      return z.NEVER;
    }
    return {
      regions,
      saveAs,
      maxPages,
      channel: channels[options.channel ?? "buy"],
      filters: toSearchFilters(options, channelFilters.data),
      outputFile: positionals[0],
    };
  });

export function listingToFeature(
  listing: ListingSummary,
): Feature<Point> | undefined {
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

Region files must be GeoJSON FeatureCollections whose features each carry
a unique id; add #id to pick one when a file holds several. Selected
regions are kept in the output.

Every point carries the listing's own metadata unchanged, plus
"type": "${POINT_TYPE}". That label is all a viewer needs to colour and
group these points apart from the points other tools contribute to the
same file; how it is drawn is the viewer's business, not this command's.

Pages hold ${SEARCH_PAGE_SIZE} listings per polygon, and Rightmove stops
serving a search past 1000 listings — narrow the filters rather than
raising --max-pages if you hit that.

--save-as additionally stores the regions as a named saved perimeter,
reusable via search --location saved-perimeter:<name>. Without it the
search writes nothing to your account.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout, stderr }) {
    const client = clientFromEnv(env, signal);
    const { files, regions } = await resolveRegionInputs(args.regions, signal);
    const featureIds = new Set<string>();
    for (const file of files) {
      for (const feature of file.collection.features) {
        const id = String(feature.id);
        if (featureIds.has(id)) {
          await stderr.write(
            encoder.encode(
              `error: duplicate feature id ${
                JSON.stringify(id)
              } across input files\n`,
            ),
          );
          return 1;
        }
        featureIds.add(id);
      }
    }
    const polylines = regions.flatMap((region) =>
      perimeterToPolylines(region.geometry)
    );

    if (args.saveAs !== undefined) {
      const existing = await listSavedPerimeters(client);
      if (findSavedPerimeter(existing, args.saveAs) !== undefined) {
        await stderr.write(
          encoder.encode(
            `error: a saved perimeter named ${
              JSON.stringify(args.saveAs)
            } already exists\n`,
          ),
        );
        return 1;
      }
      await createSavedPerimeter(client, args.saveAs, polylines);
    }

    const pages: SearchResponse[] = [];
    let resultCount = 0;
    for (const polyline of polylines) {
      const fetched = await fetchSearchPages(
        client,
        userDefinedAreaIdentifier(polyline),
        args.channel,
        1,
        args.maxPages,
        args.filters,
      );
      pages.push(...fetched);
      resultCount += fetched[0]?.resultCount ?? 0;
    }
    // de-duplicates across pages and across overlapping polygons at once
    const found = mergeSearchResults(pages);

    const featuresById = new Map<string, InputFeature | Feature<Geometry>>();
    // Points from an earlier run are not seeded: the ones still listed come
    // back from this search, and the rest are stale — carrying them forward
    // would keep sold or filtered-out listings on the map forever.
    const previousRunIds = new Set<string>();
    for (const file of files) {
      for (const feature of file.collection.features) {
        const id = String(feature.id);
        if (
          id.startsWith(FEATURE_ID_PREFIX) && feature.geometry.type === "Point"
        ) {
          previousRunIds.add(id);
          continue;
        }
        featuresById.set(id, feature);
      }
    }
    let placed = 0;
    for (const listing of found) {
      const feature = listingToFeature(listing);
      if (feature === undefined) {
        continue;
      }
      const id = String(feature.id);
      // refreshing an earlier run's point is the point; quietly replacing some
      // other feature that happens to hold the id is data loss
      const clash = featuresById.get(id);
      if (clash !== undefined && clash.geometry.type !== "Point") {
        await stderr.write(
          encoder.encode(
            `error: feature id ${
              JSON.stringify(id)
            } is already used by a ${clash.geometry.type} feature\n`,
          ),
        );
        return 1;
      }
      featuresById.set(id, feature);
      placed++;
    }
    if (placed < found.length) {
      await stderr.write(
        encoder.encode(
          `note: ${
            found.length - placed
          } of ${found.length} listings had no coordinates and were left out\n`,
        ),
      );
    }
    const staleRemoved = [...previousRunIds]
      .filter((id) => !featuresById.has(id)).length;
    if (staleRemoved > 0) {
      await stderr.write(
        encoder.encode(
          `note: ${staleRemoved} point(s) from an earlier run no longer match this search and were removed\n`,
        ),
      );
    }
    const sourceCollectionMetadata = files.flatMap(({ collection }) => {
      const { type: _type, features: _features, ...metadata } = collection;
      // A previous run's output carries its own `sources`; re-emit those
      // entries rather than wrapping them one level deeper on every re-run.
      const { sources, ...rest } = metadata;
      const inherited = Array.isArray(sources) ? sources : [];
      return [...inherited, ...(Object.keys(rest).length === 0 ? [] : [rest])];
    });
    const output: FeatureCollection<Geometry> = {
      ...(sourceCollectionMetadata.length === 0
        ? {}
        : { sources: sourceCollectionMetadata }),
      type: "FeatureCollection",
      features: [...featuresById.values()],
    };
    await Deno.writeTextFile(
      args.outputFile,
      JSON.stringify(output, null, 2) + "\n",
      { signal },
    );
    await writeJson(stdout, {
      resultCount,
      channel: args.channel,
      polygons: polylines.length,
      listings: found.length,
      points: placed,
      savedPerimeter: args.saveAs,
      outputFile: args.outputFile,
    });
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
