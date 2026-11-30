import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { propertyIdSchema } from "../lib/property_id.ts";
import { fetchPropertyDetails } from "../lib/property_search_api.ts";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { writeJson } from "@hometool/misc/encoding";

const argsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: z.tuple([propertyIdSchema], {
      error: "expected exactly one <property-id> argument",
    }),
  })
  .transform(({ positionals }) => ({ propertyId: positionals[0] }));

export const details = {
  description: "Fetch full details for a single Rightmove listing",
  options: {},
  help: `Arguments:
  <property-id>   Numeric listing id (the number in /properties/<id> URLs
                  and in search results)

Prints the validated property record as JSON. Removed listings fail with
"no longer listed" (Rightmove answers 410 Gone).

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const property = await fetchPropertyDetails(
      clientFromEnv(env, signal),
      args.propertyId,
    );
    await writeJson(stdout, property);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
