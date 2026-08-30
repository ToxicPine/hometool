import type { CommandDescriptor } from "@hometool/cli/command";
import { build } from "./commands/build.ts";
import { categories } from "./commands/categories.ts";
import { within } from "./commands/within.ts";

export const commands = {
  build,
  within,
  categories,
} satisfies Record<string, CommandDescriptor>;
