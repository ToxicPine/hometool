import type { CommandDescriptor } from "@hometool/cli/command";
import { runCli } from "@hometool/cli/main";
import { residentialAreas } from "./commands/residential_areas.ts";

const commands = {
  "residential-areas": residentialAreas,
} satisfies Record<string, CommandDescriptor>;

if (import.meta.main) {
  await runCli("fetch-geojson-maps", commands, () => Deno.env.toObject());
}
