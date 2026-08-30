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
        z.string().min(1, {
          error: "note must not be empty (use note-delete to remove one)",
        }),
      ],
      { error: "expected <property-id> and <note> arguments" },
    ),
  })
  .transform(({ positionals }) => ({
    propertyId: positionals[0],
    note: positionals[1],
  }));

export const noteSet = {
  description: "Write your private note on a Rightmove listing",
  options: {},
  help: `Arguments:
  <property-id>   Numeric listing id (the number in /properties/<id> URLs)
  <note>          Note text; replaces any note already on the listing

Notes are private to your account and there is one per listing, so this
overwrites rather than appends. Prints the note as stored by Rightmove.

The listing page is cached for a while after a write, so a details run
straight afterwards can still report the previous note.

${authedEnvHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema: optionalAuthEnvSchema,
  async run({ args, env, signal, stdout }) {
    const note = await setPropertyNote(
      clientFromEnv(env, signal),
      args.propertyId,
      args.note,
    );
    await stdout.write(
      encoder.encode(
        JSON.stringify({ propertyId: args.propertyId, note }, null, 2) + "\n",
      ),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof optionalAuthEnvSchema>;
