import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { enumOption, stringOption } from "@hometool/misc/options";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { adTypeOptionDescriptor, advertIdSchema } from "../lib/advert_args.ts";
import { sendMessage } from "../lib/message_api.ts";
import { adTypes } from "../lib/schemas.ts";
import { DEFAULT_AD_TYPE } from "../lib/search_options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      type: enumOption("type", adTypes),
      message: stringOption("message"),
    }),
    positionals: z.tuple([advertIdSchema], {
      error: "expected exactly one <advert-id> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => {
    const message = options.message?.trim();
    if (message === undefined || message === "") {
      ctx.addIssue({
        code: "custom",
        path: ["options", "message"],
        message: "expected a non-empty --message",
      });
      return z.NEVER;
    }
    return {
      advertId: positionals[0],
      adType: options.type ?? DEFAULT_AD_TYPE,
      message,
    };
  });

export const messageSend = {
  description: "Message an advertiser about their SpareRoom ad",
  options: {
    type: adTypeOptionDescriptor,
    message: {
      aliases: ["m"],
      value: "<text>",
      description: "The message to send",
    },
  },
  help: `Arguments:
  <advert-id>              The ad's numeric id (advert_id in search output)

Sends the message through SpareRoom's contact form, exactly as the
Message button on the ad page does. The advertiser receives it in their
SpareRoom inbox (and by email if they have alerts on), from your
account, with your profile attached — so write it as yourself, to a real
ad you mean to enquire about. There is no unsend.

The send creates a conversation and prints nothing: its thread_id
appears on the ad in details, the conversation sits in threads
--folder sent until it is answered, and message-reply continues it.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal }) {
    const client = clientFromEnv(env, signal);
    await sendMessage(client, args.advertId, args.adType, args.message);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
