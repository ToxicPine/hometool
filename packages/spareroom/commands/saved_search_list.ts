import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { writeJson } from "@hometool/misc/encoding";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { listSavedSearches } from "../lib/saved_search_api.ts";

const argsSchema = z.object({
  options: z.strictObject({}),
  positionals: z.tuple([], {
    error: "saved-search-list does not take arguments",
  }),
});

export const savedSearchList = {
  description: "List the saved searches on your SpareRoom account",
  options: {},
  help: `Prints a JSON array of saved searches across all three ad types:
search_id, search_name, search_type, the searched location and alert
settings. The search_id is what saved-search-delete takes, and what the
site's alert emails are generated from.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    await writeJson(stdout, await listSavedSearches(client));
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
