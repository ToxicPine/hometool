import type { CommandOptionDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { adTypes } from "./schemas.ts";
import { DEFAULT_AD_TYPE } from "./search_options.ts";

// The arguments every ad-addressed command shares, so the id syntaxes and
// the --type vocabulary are spelled once.

export const advertIdSchema = z.string().regex(/^\d+$/, {
  error: "advert id must be a number",
});

export const threadIdSchema = z.string().regex(/^\d+_\d+$/, {
  error:
    "thread id must look like <user-id>_<advert-id> (threads and details show it)",
});

export const adTypeOptionDescriptor: CommandOptionDescriptor = {
  aliases: ["t"],
  value: "<kind>",
  description: `The ad's type: ${adTypes.join(
    ", ",
  )} (default: ${DEFAULT_AD_TYPE})`,
};
