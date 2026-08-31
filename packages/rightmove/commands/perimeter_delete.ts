import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import {
  deleteSavedPerimeter,
  listSavedPerimeters,
  requireSavedPerimeter,
} from "../lib/saved_perimeter.ts";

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

Deletes every part of the perimeter.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal }) {
    const client = clientFromEnv(env, signal);
    const perimeter = requireSavedPerimeter(
      await listSavedPerimeters(client),
      args.name,
    );
    await deleteSavedPerimeter(client, perimeter);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
