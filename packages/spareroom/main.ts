#!/usr/bin/env bun
import type { CommandDescriptor } from "@hometool/cli/command";
import { runCli } from "@hometool/cli/main";
import { details } from "./commands/details.ts";
import { lookup } from "./commands/lookup.ts";
import { messageReply } from "./commands/message_reply.ts";
import { messageSend } from "./commands/message_send.ts";
import { thread } from "./commands/thread.ts";
import { savedSearchCreate } from "./commands/saved_search_create.ts";
import { savedSearchDelete } from "./commands/saved_search_delete.ts";
import { savedSearchList } from "./commands/saved_search_list.ts";
import { search } from "./commands/search.ts";
import { searchMap } from "./commands/search_map.ts";
import {
  shortlistAdd,
  shortlistList,
  shortlistRemove,
} from "./commands/shortlist.ts";
import { threads } from "./commands/threads.ts";

const commands = {
  lookup,
  search,
  "search-map": searchMap,
  details,
  "saved-search-list": savedSearchList,
  "saved-search-create": savedSearchCreate,
  "saved-search-delete": savedSearchDelete,
  "shortlist-list": shortlistList,
  "shortlist-add": shortlistAdd,
  "shortlist-remove": shortlistRemove,
  "message-send": messageSend,
  "message-reply": messageReply,
  threads,
  thread,
} satisfies Record<string, CommandDescriptor>;

if (import.meta.main) {
  await runCli("spareroom", commands, () => process.env);
}
