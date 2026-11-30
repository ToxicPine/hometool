import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { writeJson } from "@hometool/misc/encoding";
import { fetchSection, type Section } from "../lib/api.ts";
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

export function sectionCommand(
  section: Section,
  description: string,
): CommandDescriptor<typeof argsSchema, typeof envSchema> {
  return {
    description,
    usage: "<postcode>",
    options: {},
    help: `${postcodeArgumentHelp}

Returns the consumer website's aggregate ${section} payload, not a Customer
API response.

${envHelp}

${exitCodesHelp}`,
    argsSchema,
    envSchema,
    async run({ args, env, signal, stdout }) {
      const data = await fetchSection(
        clientFromEnv(env, signal),
        section,
        args.postcode,
      );
      await writeJson(stdout, data);
      return 0;
    },
  };
}
