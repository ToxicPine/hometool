import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { lookupLocations } from "../lib/property_search_api.ts";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { integerOption } from "@hometool/misc/options";
import { encoder } from "@hometool/misc/encoding";

const argsSchema = z
  .object({
    options: z.strictObject({
      limit: integerOption("limit"),
    }),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <query> argument",
    }),
  })
  .transform(({ options, positionals }) => ({
    query: positionals[0],
    limit: options.limit ?? 10,
  }));

export const lookup = {
  description: "Look up Rightmove location identifiers for a place-name query",
  options: {
    limit: {
      aliases: ["l"],
      value: "<count>",
      description: "Maximum number of matches to return (default: 10)",
    },
  },
  help: `Arguments:
  <query>   Place name to search for (e.g. "Cambridge")

Prints a JSON array of matches; pass a match's specifier (e.g.
region:274) to search --location.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const matches = await lookupLocations(
      clientFromEnv(env, signal),
      args.query,
      args.limit,
    );
    await stdout.write(
      encoder.encode(JSON.stringify(matches, null, 2) + "\n"),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
