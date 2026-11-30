import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { writeJson } from "@hometool/misc/encoding";
import { fetchAutosuggest } from "../lib/api.ts";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";

const argsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: z.tuple(
      [
        z.string().trim().min(1, {
          error: "expected a non-empty <query> argument",
        }),
      ],
      {
        error: "expected exactly one <query> argument",
      },
    ),
  })
  .transform(({ positionals }) => ({ query: positionals[0] }));

export const autosuggest = {
  description: "Suggest postcodes, streets, stations and areas",
  usage: "<query>",
  options: {},
  help: `Arguments:
  <query>  Search text accepted by Crystal Roof's website search box

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const data = await fetchAutosuggest(clientFromEnv(env, signal), args.query);
    await writeJson(stdout, data);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
