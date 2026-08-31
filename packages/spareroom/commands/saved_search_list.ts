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
import { assembleSavedSearchGroups } from "../lib/saved_search_group.ts";

const argsSchema = z.object({
  options: z.strictObject({}),
  positionals: z.tuple([], {
    error: "saved-search-list does not take arguments",
  }),
});

export const savedSearchList = {
  description: "List the saved searches on your SpareRoom account",
  options: {},
  help: `Prints a JSON array of logical saved searches across all three ad
types. A map search made from several bounding boxes is stored by SpareRoom
as <name>/1, <name>/2, ...; those parts are grouped under one name here and
listed in partIds and searches. Ordinary saved searches form groups of one.
The name deletes a whole group; a search_id or explicit <name>/<part> deletes
only that physical saved search.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    await writeJson(
      stdout,
      assembleSavedSearchGroups(await listSavedSearches(client)),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
