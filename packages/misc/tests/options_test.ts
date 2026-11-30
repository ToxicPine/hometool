import { assertEquals, assertThrows } from "@std/assert";
import {
  commaListEnumOption,
  commaListOption,
  enumOption,
  flagOption,
  integerOption,
  numberChoiceOption,
  rangedIntegerOption,
  repeatableOption,
  stringOption,
  valueOption,
} from "../options.ts";
import { z } from "zod";

function reason(
  result: { success: boolean; error?: { issues: { message: string }[] } },
) {
  return result.success ? "" : result.error?.issues[0]?.message ?? "";
}

Deno.test("a value option is taken at most once", () => {
  assertEquals(stringOption("name").parse(["a"]), "a");
  assertEquals(stringOption("name").parse(undefined), undefined);
  assertEquals(
    reason(stringOption("name").safeParse(["a", "b"])),
    "option --name may only be given once",
  );
});

Deno.test("a value option composes raw occurrences with a semantic schema", () => {
  const date = valueOption(
    "available-from",
    z.iso.date({ error: "expected an ISO date" }),
  );
  assertEquals(date.parse(["2026-09-23"]), "2026-09-23");
  assertEquals(date.parse(undefined), undefined);
  assertEquals(reason(date.safeParse(["2026-02-30"])), "expected an ISO date");
  assertEquals(
    reason(date.safeParse([true])),
    "option --available-from requires a value",
  );
});

// The tokenizer pushes `true` for a bare option; every value-taking helper
// must say "requires a value" rather than leak a type error or coerce it.
Deno.test("a bare value option is rejected by name", () => {
  assertEquals(
    reason(stringOption("location").safeParse([true])),
    "option --location requires a value",
  );
  assertEquals(
    reason(integerOption("page").safeParse([true])),
    "option --page requires a value",
  );
  assertEquals(
    reason(numberChoiceOption("radius", [0.5, 1]).safeParse([true])),
    "option --radius requires a value",
  );
  assertEquals(
    reason(rangedIntegerOption("limit", { min: 1, max: 5 }).safeParse([true])),
    "option --limit requires a value",
  );
  assertEquals(
    reason(repeatableOption("region").safeParse([true])),
    "option --region requires a value",
  );
  assertEquals(
    reason(commaListOption("keywords").safeParse([true])),
    "option --keywords requires a value",
  );
  assertEquals(
    reason(commaListEnumOption("type", ["flat"]).safeParse([true])),
    "option --type requires a value",
  );
});

// Number("") is 0 and Number("1e999") is Infinity, so neither empty values nor
// unrepresentable ones may slip through as if they were numbers.
Deno.test("numeric options reject empty, non-numeric and infinite values", () => {
  assertEquals(
    reason(integerOption("page").safeParse([""])),
    "option --page must be a number",
  );
  assertEquals(
    reason(integerOption("page").safeParse([" "])),
    "option --page must be a number",
  );
  assertEquals(
    reason(integerOption("page").safeParse(["three"])),
    "option --page must be a number",
  );
  assertEquals(
    reason(integerOption("page").safeParse(["Infinity"])),
    "option --page must be a number",
  );
  assertEquals(
    reason(integerOption("page").safeParse(["1e999"])),
    "option --page must be a number",
  );
  assertEquals(
    reason(numberChoiceOption("radius", [0.5, 1]).safeParse([""])),
    "option --radius must be a number",
  );
});

// Absent must stay distinguishable from --flag=false, so a command can tell
// "not given" from "explicitly turned off".
Deno.test("a switch takes a bare flag or an explicit boolean", () => {
  const flag = flagOption("geojson");
  assertEquals(flag.parse([true]), true);
  assertEquals(flag.parse(["true"]), true);
  assertEquals(flag.parse(["false"]), false);
  assertEquals(flag.parse(undefined), undefined);
  assertEquals(
    reason(flag.safeParse(["yes"])),
    "option --geojson must be true or false",
  );
  assertEquals(
    reason(flag.safeParse([true, true])),
    "option --geojson may only be given once",
  );
});

// The distinction that must not drift: coordinates and paths contain commas,
// so only vocabularies may be split on them.
Deno.test("repeatable keeps values verbatim, comma-list splits them", () => {
  assertEquals(
    repeatableOption("location").parse(["51.5,-0.1", "52.2,0.1"]),
    ["51.5,-0.1", "52.2,0.1"],
  );
  assertEquals(
    commaListOption("keywords").parse(["garden, garage", "loft"]),
    ["garden", "garage", "loft"],
  );
  assertEquals(commaListOption("keywords").parse(undefined), []);
});

// An occurrence that contributes nothing used to mean "no filter" silently.
Deno.test("a comma list rejects an empty value rather than ignoring it", () => {
  assertEquals(
    reason(commaListOption("type").safeParse([""])),
    "option --type has an empty value",
  );
  assertEquals(
    reason(commaListOption("type").safeParse([",,"])),
    "option --type has an empty value",
  );
  assertEquals(
    reason(commaListOption("type").safeParse(["flat,,detached"])),
    "option --type has an empty value",
  );
  assertEquals(
    reason(commaListEnumOption("type", ["flat"]).safeParse(["flat,"])),
    "option --type has an empty value",
  );
});

Deno.test("enums name their options and their allowed values", () => {
  assertEquals(enumOption("channel", ["buy", "rent"]).parse(["rent"]), "rent");
  assertEquals(
    reason(enumOption("channel", ["buy", "rent"]).safeParse(["lease"])),
    "option --channel must be one of: buy, rent",
  );
  assertEquals(
    commaListEnumOption("type", ["flat", "detached"]).parse(["flat,detached"]),
    ["flat", "detached"],
  );
});

// One message naming every offender, rather than one issue per split index.
Deno.test("a comma list enum names all the values it rejected", () => {
  assertEquals(
    reason(commaListEnumOption("type", ["flat"]).safeParse(["castle"])),
    'option --type has invalid value "castle"; allowed: flat',
  );
  assertEquals(
    reason(
      commaListEnumOption("type", ["flat", "detached"])
        .safeParse(["castle,flat,moat"]),
    ),
    'option --type has invalid values "castle", "moat"; allowed: flat, detached',
  );
});

Deno.test("numbers are coerced, bounded and checked against choices", () => {
  assertEquals(integerOption("page").parse(["3"]), 3);
  assertEquals(
    reason(integerOption("page").safeParse(["-1"])),
    "option --page must not be negative",
  );
  assertEquals(
    reason(integerOption("page").safeParse(["1.5"])),
    "option --page must be an integer",
  );
  assertEquals(numberChoiceOption("radius", [0.5, 1, 3]).parse(["3"]), 3);
  assertEquals(
    reason(numberChoiceOption("radius", [0.5, 1, 3]).safeParse(["2"])),
    "option --radius must be one of: 0.5, 1, 3",
  );
});

// The floor is stated once, here, so commands stop re-checking `page < 1`.
Deno.test("an integer option can carry a floor above zero", () => {
  assertEquals(integerOption("page", { min: 1 }).parse(["1"]), 1);
  assertEquals(
    reason(integerOption("page", { min: 1 }).safeParse(["0"])),
    "option --page must be at least 1",
  );
});

// Every way of getting it wrong gets the one message, because the fix is the
// same: read the allowed range.
Deno.test("a ranged integer answers every failure with the range", () => {
  const limit = rangedIntegerOption("limit", { min: 1, max: 100 });
  assertEquals(limit.parse(["50"]), 50);
  assertEquals(limit.parse(undefined), undefined);
  for (const value of ["", "many", "0", "101", "1.5"]) {
    assertEquals(
      reason(limit.safeParse([value])),
      "option --limit must be an integer between 1 and 100",
      `for ${JSON.stringify(value)}`,
    );
  }
  const radius = rangedIntegerOption("radius", {
    min: 500,
    max: 2000,
    multipleOf: 500,
  });
  assertEquals(radius.parse(["1500"]), 1500);
  assertEquals(
    reason(radius.safeParse(["750"])),
    "option --radius must be an integer between 500 and 2000 and a multiple of 500",
  );
});

// A range that cannot be satisfied is a bug in the command, not bad input, so
// it fails when the schema is built rather than when a user runs into it.
Deno.test("a ranged integer refuses nonsense constraints", () => {
  assertThrows(
    () => rangedIntegerOption("limit", { min: 10, max: 5 }),
    Error,
    'rangedIntegerOption("limit"): min 10 is above max 5',
  );
  assertThrows(
    () => rangedIntegerOption("limit", { min: 1, max: 10, multipleOf: 0 }),
    Error,
    "multipleOf must be a positive integer",
  );
  assertThrows(
    () => rangedIntegerOption("limit", { min: 1, max: 10, multipleOf: 2.5 }),
    Error,
    "multipleOf must be a positive integer",
  );
});
