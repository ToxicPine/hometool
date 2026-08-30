import { assert, assertEquals } from "@std/assert";
import { commands, operationCoverage } from "../registry.ts";

const HTTP_METHODS = ["get", "post", "put", "patch", "delete"] as const;

async function specOperationIds(): Promise<string[]> {
  const spec = JSON.parse(
    await Deno.readTextFile(
      new URL("../../../schemas/traveltime.json", import.meta.url),
    ),
  ) as { paths: Record<string, Record<string, { operationId?: string }>> };
  const ids: string[] = [];
  for (const pathItem of Object.values(spec.paths)) {
    for (const method of HTTP_METHODS) {
      const operationId = pathItem[method]?.operationId;
      if (operationId !== undefined) {
        ids.push(operationId);
      }
    }
  }
  return ids;
}

Deno.test("every OpenAPI operation has exactly one CLI route", async () => {
  const expected = await specOperationIds();
  assert(expected.length > 0, "specification lists no operations");
  const covered = Object.values(operationCoverage).flat();
  assertEquals(
    [...covered].sort(),
    [...new Set(covered)].sort(),
    "an operation is claimed by more than one command",
  );
  assertEquals(
    [...covered].sort(),
    [...expected].sort(),
    "commands and specification operations do not match",
  );
});

Deno.test("operation coverage names real commands", () => {
  assertEquals(
    Object.keys(operationCoverage).sort(),
    Object.keys(commands).sort(),
  );
});

Deno.test("every command documents its options", () => {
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
