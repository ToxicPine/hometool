import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { stringOption } from "@hometool/misc/options";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { threadIdSchema } from "../lib/advert_args.ts";
import { replyToThread } from "../lib/message_api.ts";

const messageOption = stringOption("message").pipe(
  z
    .string({ error: "expected a non-empty --message" })
    .trim()
    .min(1, { error: "expected a non-empty --message" }),
);

const argsSchema = z
  .object({
    options: z.strictObject({
      message: messageOption,
    }),
    positionals: z.tuple([threadIdSchema], {
      error: "expected exactly one <thread-id> argument",
    }),
  })
  .transform(({ options, positionals }) => ({
    threadId: positionals[0],
    message: options.message,
  }));

export const messageReply = {
  description: "Reply into an existing SpareRoom conversation",
  options: {
    message: {
      aliases: ["m"],
      value: "<text>",
      description: "The reply to send",
    },
  },
  help: `Arguments:
  <thread-id>              The conversation's id, as threads lists it

Posts the reply the same way the conversation page's reply box does. Use
message-send for the first contact on an ad — this command needs a
conversation that already exists. Like any message, there is no unsend.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal }) {
    const client = clientFromEnv(env, signal);
    await replyToThread(client, args.threadId, args.message);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
