#!/usr/bin/env bun
import type { CommandDescriptor } from "@hometool/cli/command";
import { runCli } from "@hometool/cli/main";
import { mergeCommand } from "./commands/merge.ts";
import {
  intersectionCommand,
  unionCommand,
} from "./commands/region_operation.ts";
import { selectCommand } from "./commands/select.ts";
import { withinCommand } from "./commands/within.ts";

const commands = {
  merge: mergeCommand,
  union: unionCommand,
  intersection: intersectionCommand,
  within: withinCommand,
  select: selectCommand,
} satisfies Record<string, CommandDescriptor>;

if (import.meta.main) {
  await runCli("geojson-ops", commands);
}
