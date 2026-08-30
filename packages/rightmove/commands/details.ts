import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { fetchPropertyDetails } from "../lib/property_search_api.ts";
import {
  clientFromEnv,
  exitCodesHelp,
  publicEnvHelp,
  publicEnvSchema,
} from "../lib/env.ts";
import { encoder } from "../lib/encoding.ts";

const argsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: z.tuple(
      [
        z.coerce.number().int().positive({
          error: "property id must be a positive integer",
        }),
      ],
      { error: "expected exactly one <property-id> argument" },
    ),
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

${publicEnvHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema: publicEnvSchema,
  async run({ args, env, signal, stdout }) {
    const property = await fetchPropertyDetails(
      clientFromEnv(env, signal),
      args.propertyId,
    );
    await stdout.write(
      encoder.encode(JSON.stringify(property, null, 2) + "\n"),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof publicEnvSchema>;
