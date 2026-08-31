import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import {
  deleteSavedSearch,
  findSavedSearch,
  listSavedSearches,
} from "../lib/saved_search_api.ts";

const argsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: z.tuple([z.string().min(1)], {
      error: "expected exactly one <name-or-id> argument",
    }),
  })
  .transform(({ positionals }) => ({ selector: positionals[0] }));

export const savedSearchDelete = {
  description: "Delete a saved search from your SpareRoom account",
  options: {},
  help: `Arguments:
  <name-or-id>             The saved search's name, or its search_id

Deleting a saved search also stops the alert emails generated from it.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal }) {
    const client = clientFromEnv(env, signal);
    const savedSearch = findSavedSearch(
      await listSavedSearches(client),
      args.selector,
    );
    await deleteSavedSearch(client, savedSearch);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
