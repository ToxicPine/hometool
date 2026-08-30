import type { CommandDescriptor } from "@hometool/cli/command";
import { regionSelectionSchema, resolveRegionInputs } from "@hometool/geojson";
import { z } from "zod";
import { encoder } from "../lib/encoding.ts";
import {
  clientFromEnv,
  exitCodesHelp,
  optionalAuthEnvSchema,
  publicEnvHelp,
} from "../lib/env.ts";
import {
  locationFormsHelp,
  type LocationSpecifier,
  parseLocationSpecifier,
  radiusAppliesTo,
  resolveLocationIdentifiers,
} from "../lib/location.ts";
import {
  enumOption,
  integerOption,
  numberChoiceOption,
  stringOption,
} from "../lib/options.ts";
import {
  perimeterToPolylines,
  userDefinedAreaIdentifier,
} from "../lib/perimeter.ts";
import {
  fetchSearchPages,
  mergeSearchResults,
  SEARCH_PAGE_SIZE,
  type SearchFilters,
} from "../lib/property_search_api.ts";
import type { SearchResponse } from "../lib/schemas.ts";
import {
  channels,
  filterOptionDescriptors,
  filterOptionSchemas,
  parseChannelFilters,
  radii,
  regionOptionDescriptor,
  sortTypes,
  toSearchFilters,
} from "../lib/search_options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      ...filterOptionSchemas,
      location: stringOption("location"),
      region: z.array(regionSelectionSchema).optional(),
      radius: numberChoiceOption("radius", radii),
      sort: enumOption("sort", ["price-asc", "price-desc", "newest", "oldest"]),
      page: integerOption("page"),
      pages: integerOption("pages"),
    }),
    positionals: z.tuple([], {
      error: "search does not take positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    const regions = options.region ?? [];
    if ((options.location === undefined) === (regions.length === 0)) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "provide either --location or one or more --region options",
      });
      return z.NEVER;
    }
    let specifier: LocationSpecifier | undefined;
    if (options.location !== undefined) {
      try {
        specifier = parseLocationSpecifier(options.location);
      } catch (error) {
        ctx.addIssue({
          code: "custom",
          path: ["options", "location"],
          message: error instanceof Error ? error.message : String(error),
        });
        return z.NEVER;
      }
    }
    const page = options.page ?? 1;
    const pages = options.pages ?? 1;
    if (page < 1 || pages < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "options --page and --pages must be at least 1",
      });
      return z.NEVER;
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
      specifier,
      regions,
      channel: channels[options.channel ?? "buy"],
      sortType: options.sort === undefined
        ? undefined
        : sortTypes[options.sort],
      radius: options.radius,
      page,
      pages,
      filters: toSearchFilters(options, channelFilters.data),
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
      description: `Radius around a typed location or point:, in miles: ${
        radii.join(", ")
      }`,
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

Region files must be GeoJSON FeatureCollections whose features each carry
a unique id; add #id to pick one when a file holds several.

${publicEnvHelp}
  RIGHTMOVE_SSO2           Only needed to resolve saved-perimeter:<name>

${exitCodesHelp}`,
  argsSchema,
  envSchema: optionalAuthEnvSchema,
  async run({ args, env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    const filters: SearchFilters = {
      ...args.filters,
      sortType: args.sortType,
    };
    let identifiers: string[];
    if (args.specifier !== undefined) {
      identifiers = await resolveLocationIdentifiers(
        args.specifier,
        client,
        args.radius,
      );
      if (radiusAppliesTo(args.specifier)) {
        filters.radius = args.radius;
      }
    } else {
      const { regions } = await resolveRegionInputs(args.regions, signal);
      identifiers = regions
        .flatMap((region) => perimeterToPolylines(region.geometry))
        .map(userDefinedAreaIdentifier);
    }
    const pages: SearchResponse[] = [];
    let resultCount = 0;
    for (const identifier of identifiers) {
      const fetched = await fetchSearchPages(
        client,
        identifier,
        args.channel,
        args.page,
        args.pages,
        filters,
      );
      pages.push(...fetched);
      resultCount += fetched[0]?.resultCount ?? 0;
    }
    const output = {
      resultCount,
      channel: args.channel,
      page: args.page,
      pagesFetched: pages.length,
      pageSize: SEARCH_PAGE_SIZE,
      totalPages: identifiers.length === 1
        ? pages[0]?.pagination.total ?? 0
        : undefined,
      locations: identifiers,
      properties: mergeSearchResults(pages),
    };
    await stdout.write(
      encoder.encode(JSON.stringify(output, null, 2) + "\n"),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof optionalAuthEnvSchema>;
