import { runCli } from "@hometool/cli/main";
import { commands } from "./registry.ts";

if (import.meta.main) {
  await runCli("foursquare", commands, () => Deno.env.toObject());
}
