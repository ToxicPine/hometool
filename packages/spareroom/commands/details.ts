import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { writeJson } from "@hometool/misc/encoding";
import { enumOption } from "@hometool/misc/options";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { adTypeOptionDescriptor, advertIdSchema } from "../lib/advert_args.ts";
import { fetchAdvertDetail } from "../lib/search_api.ts";
import { adTypes } from "../lib/schemas.ts";
import { DEFAULT_AD_TYPE } from "../lib/search_options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      type: enumOption("type", adTypes),
    }),
    positionals: z.tuple([advertIdSchema], {
      error: "expected exactly one <advert-id> argument",
    }),
  })
  .transform(({ options, positionals }) => ({
    advertId: positionals[0],
    adType: options.type ?? DEFAULT_AD_TYPE,
  }));

export const details = {
  description: "Print the full JSON details of one SpareRoom ad",
  options: {
    type: adTypeOptionDescriptor,
  },
  help: `Arguments:
  <advert-id>              The ad's numeric id (advert_id in search output)

Prints the ad's advert_summary: full ad text, rooms and amenities,
advertiser details, and — once you have messaged the advertiser — the
conversation's thread_id.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    const detail = await fetchAdvertDetail(client, args.advertId, args.adType);
    await writeJson(stdout, detail);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
