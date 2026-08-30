import type { CommandDescriptor } from "@hometool/cli/command";
import { runCli } from "@hometool/cli/main";
import { mergeCommand } from "./commands/merge.ts";
import { intersectionCommand } from "./commands/region_operation.ts";
import { unionCommand } from "./commands/region_operation.ts";
import { withinCommand } from "./commands/within.ts";

const commands = {
  merge: mergeCommand,
  union: unionCommand,
  intersection: intersectionCommand,
  within: withinCommand,
} satisfies Record<string, CommandDescriptor>;

if (import.meta.main) {
  await runCli("transform-map", commands);
}
