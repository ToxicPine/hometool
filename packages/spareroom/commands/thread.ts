import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { writeJson } from "@hometool/misc/encoding";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { threadIdSchema } from "../lib/advert_args.ts";
import { fetchThread } from "../lib/message_api.ts";

const argsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: z.tuple([threadIdSchema], {
      error: "expected exactly one <thread-id> argument",
    }),
  })
  .transform(({ positionals }) => ({ threadId: positionals[0] }));

export const thread = {
  description: "Print one SpareRoom conversation with its message history",
  options: {},
  help: `Arguments:
  <thread-id>              The conversation's id, as threads lists it and
                           details reports it once you have messaged an ad

Prints a JSON object with the other party and the conversation's
messages oldest first: text, direction (out is you), delivery status and
timestamps.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    await writeJson(stdout, await fetchThread(client, args.threadId));
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
