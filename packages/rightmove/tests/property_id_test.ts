import { test } from "bun:test";
import { assertEquals } from "../../../tests/assert.ts";
import { details } from "../commands/details.ts";
import { propertyIdSchema } from "../lib/property_id.ts";

test("a property id is the digits from its URL, nothing looser", () => {
  assertEquals(propertyIdSchema.parse("92408700"), 92408700);
  // every one of these is a number to Number(), and none is a listing
  for (const value of ["1e3", " 12", "0x10", "12.5", "-3", "", "92408700 "]) {
    assertEquals(propertyIdSchema.safeParse(value).success, false);
  }
  assertEquals(propertyIdSchema.safeParse("0").success, false);
});

test("details takes one property id and says so", () => {
  const parsed = details.argsSchema.safeParse({
    options: {},
    positionals: ["1e3"],
  });
  if (parsed.success) {
    throw new Error("expected the arguments to be rejected");
  }
  assertEquals(
    parsed.error.issues[0]?.message,
    "property id must be the digits from a /properties/<id> URL, e.g. 92408700",
  );
});
