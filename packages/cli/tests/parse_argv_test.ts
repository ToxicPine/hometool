import { test } from "bun:test";
import { assertEquals } from "../../../tests/assert.ts";
import type { CommandOptionDescriptor, RawArgs } from "../command.ts";
import { asksForHelp, parseArgv } from "../main.ts";

// `<...>` marks a value the option cannot do without; `[...]` one it can;
// `verbose` declares none. The three take different paths through the parser.
const descriptors: Record<string, CommandOptionDescriptor> = {
  from: { aliases: ["f"], value: "<lat,lng>", description: "Origin" },
  geojson: { aliases: ["g"], value: "[true|false]", description: "As GeoJSON" },
  verbose: { aliases: ["v"], description: "Say more" },
};

const cases: [name: string, argv: string[], expected: RawArgs][] = [
  ["nothing at all", [], { options: {}, positionals: [] }],
  ["positionals", ["a", "b"], { options: {}, positionals: ["a", "b"] }],
  [
    "a bare flag",
    ["--verbose"],
    { options: { verbose: [true] }, positionals: [] },
  ],
  [
    "an alias canonicalised to its option",
    ["-v"],
    { options: { verbose: [true] }, positionals: [] },
  ],
  [
    "a required value",
    ["--from", "51.5,-0.1"],
    { options: { from: ["51.5,-0.1"] }, positionals: [] },
  ],
  // The point of the required/optional distinction: a negative latitude is a
  // value, not the next option, so the equals form is no longer compulsory.
  [
    "a dash-leading required value",
    ["-f", "-0.5,51.2"],
    { options: { from: ["-0.5,51.2"] }, positionals: [] },
  ],
  [
    "the equals form",
    ["--from=-0.5,51.2"],
    { options: { from: ["-0.5,51.2"] }, positionals: [] },
  ],
  [
    "an empty equals form",
    ["--from="],
    { options: { from: [""] }, positionals: [] },
  ],
  [
    "an optional value taken when it does not look like an option",
    ["--geojson", "false"],
    { options: { geojson: ["false"] }, positionals: [] },
  ],
  [
    "an optional value declining a dash-leading token",
    ["--geojson", "-f", "1,2"],
    { options: { geojson: [true], from: ["1,2"] }, positionals: [] },
  ],
  [
    "an undeclared option keeping the cautious lookahead",
    ["--mystery", "-x"],
    { options: { mystery: [true], x: [true] }, positionals: [] },
  ],
  [
    "a bare dash as a positional",
    ["a", "-", "b"],
    { options: {}, positionals: ["a", "-", "b"] },
  ],
  [
    "a bare dash as a value",
    ["--from", "-"],
    { options: { from: ["-"] }, positionals: [] },
  ],
  [
    "the terminator, never eaten as a required value",
    ["--from", "--", "-x"],
    { options: { from: [true] }, positionals: ["-x"] },
  ],
  [
    "everything after the terminator",
    ["--", "--from", "x"],
    { options: {}, positionals: ["--from", "x"] },
  ],
  [
    "repeated occurrences, in order",
    ["--from", "a", "-f", "b", "--from=c"],
    { options: { from: ["a", "b", "c"] }, positionals: [] },
  ],
  // Unchanged, and a wart worth knowing about: an option that declares no
  // value at all still swallows a plain next token, so a positional after a
  // switch has to be fenced off with `--`.
  [
    "a valueless option swallowing the next plain token",
    ["run", "--verbose", "out.json"],
    { options: { verbose: ["out.json"] }, positionals: ["run"] },
  ],
  [
    "a positional fenced off from a valueless option",
    ["run", "--verbose", "--", "out.json"],
    { options: { verbose: [true] }, positionals: ["run", "out.json"] },
  ],
];

test("parseArgv splits tokens into occurrences and positionals", async () => {
  for (const [name, argv, expected] of cases) {
    {
      // name

      assertEquals(parseArgv(argv, descriptors), expected);
    }
  }
});

test("help is spotted before aliases and before the terminator", () => {
  assertEquals(asksForHelp(["--help"]), true);
  assertEquals(asksForHelp(["-h"]), true);
  assertEquals(asksForHelp(["query", "--help"]), true);
  // Read raw, so an option that would otherwise swallow it cannot hide it.
  assertEquals(asksForHelp(["--from", "--help"]), true);
  assertEquals(asksForHelp([]), false);
  assertEquals(asksForHelp(["--verbose"]), false);
  assertEquals(asksForHelp(["--", "--help"]), false);
  assertEquals(asksForHelp(["--help=yes"]), false);
});
