import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import {
  authedEnvHelp,
  clientFromEnv,
  exitCodesHelp,
  optionalAuthEnvSchema,
} from "../lib/env.ts";
import {
  deleteSavedPerimeter,
  listSavedPerimeters,
  requireSavedPerimeter,
} from "../lib/saved_perimeter.ts";
import { encoder } from "../lib/encoding.ts";

const argsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: z.tuple([z.string().min(1)], {
      error: "expected exactly one <perimeter-name> argument",
    }),
  })
  .transform(({ positionals }) => ({ name: positionals[0] }));

export const perimeterDelete = {
  description: "Delete a saved Rightmove search perimeter and all its parts",
  options: {},
  help: `Arguments:
  <perimeter-name>   Name shown by perimeter-list

Deletes every part of the perimeter and prints the removed record.

${authedEnvHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema: optionalAuthEnvSchema,
  async run({ args, env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    const perimeter = requireSavedPerimeter(
      await listSavedPerimeters(client),
      args.name,
    );
    await deleteSavedPerimeter(client, perimeter);
    await stdout.write(
      encoder.encode(
        JSON.stringify(
          { deleted: { name: perimeter.name, partIds: perimeter.partIds } },
          null,
          2,
        ) + "\n",
      ),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof optionalAuthEnvSchema>;
