#!/usr/bin/env bun
import type { CommandDescriptor } from "@hometool/cli/command";
import { runCli } from "@hometool/cli/main";
import { details } from "./commands/details.ts";
import { lookup } from "./commands/lookup.ts";
import { noteDelete } from "./commands/note_delete.ts";
import { noteSet } from "./commands/note_set.ts";
import { perimeterCreate } from "./commands/perimeter_create.ts";
import { perimeterDelete } from "./commands/perimeter_delete.ts";
import { perimeterList } from "./commands/perimeter_list.ts";
import { perimeterUpdate } from "./commands/perimeter_update.ts";
import { search } from "./commands/search.ts";
import { searchMap } from "./commands/search_map.ts";

const commands = {
  lookup,
  search,
  "search-map": searchMap,
  details,
  "note-set": noteSet,
  "note-delete": noteDelete,
  "perimeter-list": perimeterList,
  "perimeter-create": perimeterCreate,
  "perimeter-update": perimeterUpdate,
  "perimeter-delete": perimeterDelete,
} satisfies Record<string, CommandDescriptor>;

if (import.meta.main) {
  await runCli("rightmove", commands, () => process.env);
}
