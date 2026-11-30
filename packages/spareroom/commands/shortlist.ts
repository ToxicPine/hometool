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
import { listShortlist, mutateShortlist } from "../lib/shortlist_api.ts";
import { adTypes } from "../lib/schemas.ts";
import { DEFAULT_AD_TYPE } from "../lib/search_options.ts";

const listArgsSchema = z.object({
  options: z.strictObject({}),
  positionals: z.tuple([], {
    error: "shortlist-list does not take arguments",
  }),
});

export const shortlistList = {
  description: "List the ads saved on your SpareRoom shortlist",
  options: {},
  help: `Prints a JSON array of the saved ads, in the same summary shape the
search command outputs.

${envHelp}

${exitCodesHelp}`,
  argsSchema: listArgsSchema,
  envSchema,
  async run({ env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    await writeJson(stdout, await listShortlist(client));
    return 0;
  },
} satisfies CommandDescriptor<typeof listArgsSchema, typeof envSchema>;

const mutateArgsSchema = z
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

function shortlistMutation(operation: "add" | "remove") {
  return {
    description:
      operation === "add"
        ? "Save an ad to your SpareRoom shortlist"
        : "Remove an ad from your SpareRoom shortlist",
    options: { type: adTypeOptionDescriptor },
    help: `Arguments:
  <advert-id>              The ad's numeric id (advert_id in search output)

${envHelp}

${exitCodesHelp}`,
    argsSchema: mutateArgsSchema,
    envSchema,
    async run({
      args,
      env,
      signal,
    }: Parameters<
      CommandDescriptor<typeof mutateArgsSchema, typeof envSchema>["run"]
    >[0]) {
      const client = clientFromEnv(env, signal);
      await mutateShortlist(client, operation, args.advertId, args.adType);
      return 0;
    },
  } satisfies CommandDescriptor<typeof mutateArgsSchema, typeof envSchema>;
}

export const shortlistAdd = shortlistMutation("add");
export const shortlistRemove = shortlistMutation("remove");
