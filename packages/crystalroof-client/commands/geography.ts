import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { writeJson } from "@hometool/misc/encoding";
import { fetchGeography } from "../lib/api.ts";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { postcodeArgumentHelp, postcodeSchema } from "../lib/postcode.ts";

const argsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: z.tuple([postcodeSchema], {
      error: "expected exactly one <postcode> argument",
    }),
  })
  .transform(({ positionals }) => ({ postcode: positionals[0] }));

export const geography = {
  description: "Fetch the website's geography record for a postcode",
  usage: "<postcode>",
  options: {},
  help: `${postcodeArgumentHelp}

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const data = await fetchGeography(
      clientFromEnv(env, signal),
      args.postcode,
    );
    await writeJson(stdout, data);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
