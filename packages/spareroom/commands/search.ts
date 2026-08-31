import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { writeJson } from "@hometool/misc/encoding";
import {
  integerOption,
  numberChoiceOption,
  stringOption,
} from "@hometool/misc/options";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import {
  createSearch,
  fetchSearchPages,
  mergeSearchResults,
  resultsResource,
} from "../lib/search_api.ts";
import {
  filterOptionDescriptors,
  filterOptionSchemas,
  milesFromMaxChoices,
  toSearchFilters,
} from "../lib/search_options.ts";

const DEFAULT_PAGE_SIZE = 25;

const argsSchema = z
  .object({
    options: z.strictObject({
      ...filterOptionSchemas,
      where: stringOption("where"),
      "miles-from-max": numberChoiceOption(
        "miles-from-max",
        milesFromMaxChoices,
      ),
      page: integerOption("page", { min: 1 }),
      pages: integerOption("pages", { min: 1 }),
      "page-size": integerOption("page-size", { min: 1 }),
    }),
    positionals: z.tuple([], {
      error: "search does not take positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    if (options.where === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "where"],
        message: "expected a --where location (lookup finds the exact names)",
      });
      return z.NEVER;
    }
    return {
      where: options.where,
      milesFromMax: options["miles-from-max"],
      page: options.page ?? 1,
      pages: options.pages ?? 1,
      pageSize: options["page-size"] ?? DEFAULT_PAGE_SIZE,
      filters: toSearchFilters(options),
    };
  });

export const search = {
  description: "Search SpareRoom ads around a named location",
  options: {
    where: {
      aliases: ["w"],
      value: "<place>",
      description: "Area, station or postcode to search around",
    },
    "miles-from-max": {
      value: "<miles>",
      description: `Widen the search this many miles: ${
        milesFromMaxChoices.join(", ")
      }`,
    },
    ...filterOptionDescriptors,
    page: { value: "<n>", description: "1-based results page (default: 1)" },
    pages: {
      value: "<n>",
      description: "Number of consecutive pages to fetch (default: 1)",
    },
    "page-size": {
      value: "<n>",
      description: `Listings per page (default: ${DEFAULT_PAGE_SIZE})`,
    },
  },
  help: `Prints a JSON object with the result count, pagination and ads.

The search is created on SpareRoom's side first, exactly as the site's
own search form does — that is what makes all three ad types and every
filter expressible — and its search_id is included in the output, ready
for saved-search-create.

--type offered searches rooms; wanted and buddyup search people, whose
ads carry areas rather than coordinates. Filters describe rooms, so most
apply to offered searches; SpareRoom silently ignores the ones an ad
type does not use, and the help marks which ones those are.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    const searchId = await createSearch(
      client,
      args.filters.adType,
      args.where,
      args.milesFromMax,
      args.filters.params,
    );
    const pages = await fetchSearchPages(
      client,
      resultsResource(args.filters.adType),
      { searchId },
      args.page,
      args.pages,
      args.pageSize,
    );
    await writeJson(stdout, {
      searchId,
      adType: args.filters.adType,
      count: pages[0]?.count ?? 0,
      page: args.page,
      pagesFetched: pages.length,
      pageSize: args.pageSize,
      totalPages: pages[0]?.pages ?? 0,
      results: mergeSearchResults(pages),
    });
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
