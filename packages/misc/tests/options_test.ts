import { assertEquals } from "@std/assert";
import {
  commaListEnumOption,
  commaListOption,
  enumOption,
  flagOption,
  integerOption,
  numberChoiceOption,
  repeatableOption,
  stringOption,
} from "../options.ts";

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

// Number("") is 0, so empty and blank values must not slip through as zero.
Deno.test("numeric options reject empty and non-numeric values", () => {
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
    reason(numberChoiceOption("radius", [0.5, 1]).safeParse([""])),
    "option --radius must be a number",
  );
});

Deno.test("a switch takes a bare flag or an explicit boolean", () => {
  const flag = flagOption("geojson");
  assertEquals(flag.parse([true]), true);
  assertEquals(flag.parse(["true"]), true);
  assertEquals(flag.parse(["false"]), false);
  assertEquals(flag.parse(undefined), false);
  assertEquals(
    reason(flag.safeParse(["yes"])),
    "option --geojson must be true or false",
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
  assertEquals(
    reason(commaListEnumOption("type", ["flat"]).safeParse(["castle"])),
    "option --type must be one of: flat",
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
