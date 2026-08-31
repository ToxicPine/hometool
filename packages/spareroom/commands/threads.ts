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
import { listThreads, threadFolders } from "../lib/message_api.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      folder: enumOption("folder", threadFolders).default("inbox"),
    }),
    positionals: z.tuple([], {
      error: "threads does not take arguments",
    }),
  })
  .transform(({ options }) => ({ folder: options.folder }));

export const threads = {
  description: "List the message threads in your SpareRoom inbox",
  options: {
    folder: {
      aliases: ["f"],
      value: "<folder>",
      description: `Inbox folder: ${threadFolders.join(", ")} (default: inbox)`,
    },
  },
  help: `Prints a JSON array of conversations in the chosen folder: who
with, which ad, the latest snippet, unread count and the thread_id that
the thread and message-reply commands take.

A first contact nobody has answered yet lives in the sent folder only —
inbox holds conversations that have incoming messages.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    await writeJson(stdout, await listThreads(client, args.folder));
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
