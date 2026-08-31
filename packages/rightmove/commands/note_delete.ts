import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { setPropertyNote } from "../lib/note_api.ts";
import { propertyIdSchema } from "../lib/property_id.ts";

const argsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: z.tuple([propertyIdSchema], {
      error: "expected exactly one <property-id> argument",
    }),
  })
  .transform(({ positionals }) => ({ propertyId: positionals[0] }));

export const noteDelete = {
  description: "Remove your private note from a Rightmove listing",
  options: {},
  help: `Arguments:
  <property-id>   Numeric listing id (the number in /properties/<id> URLs)

Rightmove has no delete endpoint for notes, so this stores an empty one.
Removing a note that was never there succeeds and changes nothing.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal }) {
    await setPropertyNote(clientFromEnv(env, signal), args.propertyId, "");
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
