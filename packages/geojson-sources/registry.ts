import type { CommandDescriptor } from "@hometool/cli/command";
import { postcodes } from "./commands/postcodes.ts";
import { residential } from "./commands/residential.ts";

export const commands = {
  postcodes,
  residential,
} satisfies Record<string, CommandDescriptor>;
