import { test } from "bun:test";
import { assert } from "../../../tests/assert.ts";
import { commands } from "../registry.ts";

test("every command documents its options", () => {
  for (const [name, command] of Object.entries(commands)) {
    assert(command.description.length > 0, `${name} has no description`);
    assert(command.help.length > 0, `${name} has no help text`);
    const aliases = new Set<string>();
    for (const [option, descriptor] of Object.entries(command.options)) {
      assert(
        descriptor.description.length > 0,
        `${name} option --${option} has no description`,
      );
      for (const alias of "aliases" in descriptor ? descriptor.aliases : []) {
        assert(
          !(alias in command.options),
          `${name} alias -${alias} shadows an option name`,
        );
        assert(!aliases.has(alias), `${name} duplicates alias -${alias}`);
        aliases.add(alias);
      }
    }
  }
});
