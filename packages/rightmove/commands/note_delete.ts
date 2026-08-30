import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import {
  authedEnvHelp,
  clientFromEnv,
  exitCodesHelp,
  optionalAuthEnvSchema,
} from "../lib/env.ts";
import { setPropertyNote } from "../lib/note_api.ts";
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

export const noteDelete = {
  description: "Remove your private note from a Rightmove listing",
  options: {},
  help: `Arguments:
  <property-id>   Numeric listing id (the number in /properties/<id> URLs)

Rightmove has no delete endpoint for notes, so this stores an empty one.
Removing a note that was never there succeeds and changes nothing.

${authedEnvHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema: optionalAuthEnvSchema,
  async run({ args, env, signal, stdout }) {
    await setPropertyNote(clientFromEnv(env, signal), args.propertyId, "");
    await stdout.write(
      encoder.encode(
        JSON.stringify({ deleted: { propertyId: args.propertyId } }, null, 2) +
          "\n",
      ),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof optionalAuthEnvSchema>;
