import { assertEquals } from "@std/assert";
import { flagOption } from "@hometool/misc/options";

const geojson = flagOption("geojson");

Deno.test("a bare flag reads as true, an absent one as false", () => {
  assertEquals(geojson.parse([true]), true);
  assertEquals(geojson.parse(undefined), false);
});

Deno.test("a flag takes an explicit true or false", () => {
  assertEquals(geojson.parse(["true"]), true);
  assertEquals(geojson.parse(["false"]), false);
});

Deno.test("anything else is rejected by name", () => {
  const parsed = geojson.safeParse(["yes"]);
  assertEquals(parsed.success, false);
  assertEquals(
    parsed.success ? "" : parsed.error.issues[0]?.message,
    "option --geojson must be true or false",
  );
  // the tokenizer hands a trailing positional to the option; say so plainly
  assertEquals(geojson.safeParse(["out.geojson"]).success, false);
});

Deno.test("a flag may still only be given once", () => {
  const parsed = geojson.safeParse(["true", "false"]);
  assertEquals(parsed.success, false);
  assertEquals(
    parsed.success ? "" : parsed.error.issues[0]?.message,
    "option --geojson may only be given once",
  );
});
