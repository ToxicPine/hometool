import type { CommandDescriptor } from "@hometool/cli/command";
import {
  type RegionFeature,
  regionHelp,
  regionOption,
  regionOptionDescriptor,
  resolveRegionInputs,
} from "@hometool/geojson";
import { z } from "zod";
import { writeJson } from "@hometool/misc/encoding";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import {
  locationFormsHelp,
  locationSpecifierSchema,
  radiusAppliesTo,
  resolveLocationIdentifiers,
} from "../lib/location.ts";
import {
  enumOption,
  integerOption,
  numberChoiceOption,
  valueOption,
} from "@hometool/misc/options";
import { userDefinedAreaIdentifier } from "../lib/perimeter.ts";
import {
  mergeSearchResults,
  SEARCH_PAGE_SIZE,
  searchAllAreas,
  type SearchFilters,
} from "../lib/property_search_api.ts";
import {
  filterOptionDescriptors,
  filterOptionSchemas,
  parseChannelOptions,
  radii,
  sortTypes,
  toSearchFilters,
} from "../lib/search_options.ts";
import { prepareSearchGeometry } from "../lib/search_geometry.ts";
import { listingsWithinRegions } from "../lib/region_filter.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      ...filterOptionSchemas,
      location: valueOption("location", locationSpecifierSchema),
      region: regionOption("region"),
      radius: numberChoiceOption("radius", radii),
      sort: enumOption("sort", ["price-asc", "price-desc", "newest", "oldest"]),
      page: integerOption("page", { min: 1 }).default(1),
      pages: integerOption("pages", { min: 1 }).default(1),
    }),
    positionals: z.tuple([], {
      error: "search does not take positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    const { location, region: regions } = options;
    if (location !== undefined && regions.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message:
          "provide either --location or --region options, not both: a search covers one area or the other",
      });
      return z.NEVER;
    }
    if (location === undefined && regions.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "provide --location, or one or more --region options",
      });
      return z.NEVER;
    }
    const channelOptions = parseChannelOptions(options, ctx);
    if (channelOptions === undefined) {
      return z.NEVER;
    }
    const filters: SearchFilters = {
      ...toSearchFilters(options, channelOptions),
      sortType:
        options.sort === undefined ? undefined : sortTypes[options.sort],
      radius:
        location !== undefined && radiusAppliesTo(location)
          ? options.radius
          : undefined,
    };
    return {
      location,
      regions,
      radius: options.radius,
      page: options.page,
      pages: options.pages,
      filters,
    };
  });

export const search = {
  description: "Search Rightmove listings in a location, region or circle",
  options: {
    location: {
      aliases: ["l"],
      value: "<spec>",
      description:
        "Where to search: region:274, saved-perimeter:<name|id>, point:<lon>,<lat>, or raw TYPE^ID",
    },
    region: regionOptionDescriptor,
    ...filterOptionDescriptors,
    radius: {
      value: "<miles>",
      description: `Radius around a typed location or point:, in miles: ${radii.join(
        ", ",
      )}`,
    },
    sort: {
      aliases: ["s"],
      value: "<order>",
      description: "Sort order: price-asc, price-desc, newest, oldest",
    },
    page: { value: "<n>", description: "1-based results page (default: 1)" },
    pages: {
      value: "<n>",
      description: "Number of consecutive pages to fetch (default: 1)",
    },
  },
  help: `Prints a JSON object with resultCount, pagination and properties.

${locationFormsHelp}

Every location resolves to one or more single-polygon searches whose
results are aggregated and de-duplicated, so a saved perimeter or several
--region selections behave as one search area. Pages hold ${SEARCH_PAGE_SIZE}
listings per polygon; resultCount sums the per-polygon totals and
totalPages is reported only for single-polygon searches.

Rightmove cannot represent polygon holes. For --region inputs with holes,
the outer rings are searched with the holes filled and properties in the
fetched pages are post-filtered against the original GeoJSON. resultCount
remains Rightmove's pre-filter candidate count.

${regionHelp}

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    let identifiers: string[];
    let exactRegions: RegionFeature[] | undefined;
    if (args.location !== undefined) {
      identifiers = await resolveLocationIdentifiers(
        args.location,
        client,
        args.radius,
      );
    } else {
      const { regions } = await resolveRegionInputs(args.regions, signal);
      const searchGeometries = regions.map((region) =>
        prepareSearchGeometry(region.geometry),
      );
      identifiers = searchGeometries
        .flatMap((geometry) => geometry.polylines)
        .map(userDefinedAreaIdentifier);
      if (searchGeometries.some((geometry) => geometry.requiresFiltering)) {
        exactRegions = regions;
      }
    }
    const { pages, resultCount } = await searchAllAreas(
      client,
      identifiers,
      args.page,
      args.pages,
      args.filters,
    );
    const candidates = mergeSearchResults(pages);
    const properties =
      exactRegions === undefined
        ? candidates
        : listingsWithinRegions(candidates, exactRegions);
    await writeJson(stdout, {
      resultCount,
      channel: args.filters.channel,
      page: args.page,
      pagesFetched: pages.length,
      pageSize: SEARCH_PAGE_SIZE,
      totalPages:
        identifiers.length === 1
          ? (pages[0]?.pagination.total ?? 0)
          : undefined,
      locations: identifiers,
      properties,
    });
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
