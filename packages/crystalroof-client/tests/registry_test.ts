import { test } from "bun:test";
import { assert, assertStringIncludes } from "../../../tests/assert.ts";
import { commands } from "../registry.ts";

test("commands document browser-session authentication and exit codes", () => {
  for (const [name, command] of Object.entries(commands)) {
    assert(command.description.length > 0, `${name} has no description`);
    assert(command.usage?.includes("<") === true, `${name} has no usage`);
    assertStringIncludes(command.help, "CRYSTALROOF_CLIENT_AWS_WAF_TOKEN");
    assertStringIncludes(command.help, "Exit codes:");
  }
});
