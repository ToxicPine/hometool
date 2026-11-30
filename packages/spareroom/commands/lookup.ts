import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { writeJson } from "@hometool/misc/encoding";
import { integerOption } from "@hometool/misc/options";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { lookupLocations } from "../lib/search_api.ts";

const DEFAULT_LIMIT = 10;

const argsSchema = z
  .object({
    options: z.strictObject({
      limit: integerOption("limit", { min: 1 }).default(DEFAULT_LIMIT),
    }),
    positionals: z.tuple([z.string().min(1)], {
      error: "expected exactly one <query> argument",
    }),
  })
  .transform(({ options, positionals }) => ({
    query: positionals[0],
    limit: options.limit,
  }));

export const lookup = {
  description: "Find the location names SpareRoom searches understand",
  options: {
    limit: {
      value: "<n>",
      description: `Maximum number of matches (default: ${DEFAULT_LIMIT})`,
    },
  },
  help: `Arguments:
  <query>                  Partial area, station or postcode text

Prints a JSON array of matches. A match's search_string is the value the
search commands' --where option wants.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    // the autocompleter treats its limit loosely, so the cap is enforced here
    const matches = (
      await lookupLocations(client, args.query, args.limit)
    ).slice(0, args.limit);
    await writeJson(stdout, matches);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
