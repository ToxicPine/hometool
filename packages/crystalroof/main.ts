import { runCli } from "@hometool/cli/main";
import { commands } from "./registry.ts";

if (import.meta.main) {
  await runCli("crystalroof", commands, () => Deno.env.toObject());
}
