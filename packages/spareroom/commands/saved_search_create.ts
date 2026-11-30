import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import {
  flagOption,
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
  createSavedSearch,
  listSavedSearches,
} from "../lib/saved_search_api.ts";
import {
  requireNameAvailable,
  savedSearchNameOption,
} from "../lib/saved_search_group.ts";
import { createSearch } from "../lib/search_api.ts";
import {
  filterOptionDescriptors,
  filterOptionSchemas,
  milesFromMaxChoices,
  toSearchFilters,
} from "../lib/search_options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      ...filterOptionSchemas,
      where: stringOption("where"),
      "miles-from-max": numberChoiceOption(
        "miles-from-max",
        milesFromMaxChoices,
      ),
      name: savedSearchNameOption("name"),
      "daily-alerts": flagOption("daily-alerts"),
      "instant-alerts": flagOption("instant-alerts"),
    }),
    positionals: z.tuple([], {
      error: "saved-search-create does not take positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    const { where, name } = options;
    for (const [flag, value] of [
      ["where", where],
      ["name", name],
    ] as const) {
      if (value === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["options", flag],
          message: `expected a --${flag} option`,
        });
      }
    }
    if (where === undefined || name === undefined) {
      return z.NEVER;
    }
    return {
      where,
      name,
      milesFromMax: options["miles-from-max"],
      alerts: {
        daily: options["daily-alerts"] ?? false,
        instant: options["instant-alerts"] ?? false,
      },
      filters: toSearchFilters(options),
    };
  });

export const savedSearchCreate = {
  description: "Create a named saved search on your SpareRoom account",
  options: {
    name: {
      aliases: ["n"],
      value: "<name>",
      description: "Name for the saved search",
    },
    where: {
      aliases: ["w"],
      value: "<place>",
      description: "Area, station or postcode to search around",
    },
    "miles-from-max": {
      value: "<miles>",
      description: `Widen the search this many miles: ${milesFromMaxChoices.join(
        ", ",
      )}`,
    },
    "daily-alerts": {
      value: "[true|false]",
      description: "Receive daily summary alert emails (default: false)",
    },
    "instant-alerts": {
      value: "[true|false]",
      description: "Receive instant alert emails (default: false)",
    },
    ...filterOptionDescriptors,
  },
  help: `Runs the same search creation as the search command, then names the
result, which is what makes it appear under the account's saved
searches. Alert emails are off unless asked for — SpareRoom's own
default would enable the daily summary.

The name is checked against the existing saved searches first, so a
taken name fails before anything is created on the account. Prints
nothing; saved-search-list shows the result.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal }) {
    const client = clientFromEnv(env, signal);
    requireNameAvailable(await listSavedSearches(client), args.name);
    const searchId = await createSearch(
      client,
      args.filters.adType,
      args.where,
      args.milesFromMax,
      args.filters.params,
    );
    await createSavedSearch(
      client,
      searchId,
      args.filters.adType,
      args.name,
      args.alerts,
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
