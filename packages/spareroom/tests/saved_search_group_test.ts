import { test } from "bun:test";
import { assertEquals, assertThrows } from "../../../tests/assert.ts";
import { SpareroomError } from "../lib/http.ts";
import {
  assembleSavedSearchGroups,
  findSavedSearchGroup,
  requireNameAvailable,
  savedSearchNameOption,
} from "../lib/saved_search_group.ts";
import { savedSearchesResponseSchema } from "../lib/schemas.ts";
import { fixture } from "./helpers.ts";

const recorded = savedSearchesResponseSchema.parse(
  JSON.parse(fixture("saved_searches.json")),
).saved_searches;

test("saved search names cannot be confused with ids or part names", () => {
  const schema = savedSearchNameOption("name");
  assertEquals(schema.safeParse(["commute"]).success, true);
  assertEquals(schema.safeParse(["commute/1"]).success, false);
  assertEquals(schema.safeParse(["123456"]).success, false);
});

test("requireNameAvailable rejects a taken logical name", () => {
  requireNameAvailable(recorded, "fresh-name");
  assertThrows(
    () => requireNameAvailable(recorded, "hometool-test"),
    SpareroomError,
    "already exists",
  );
});

test("multipart map searches assemble and resolve as one group", () => {
  const parts = [
    { ...recorded[0], search_id: "201", search_name: "commute/1" },
    { ...recorded[0], search_id: "202", search_name: "commute/2" },
  ];
  assertEquals(assembleSavedSearchGroups(parts), [
    {
      name: "commute",
      partIds: ["201", "202"],
      searches: parts,
    },
  ]);
  assertEquals(
    findSavedSearchGroup(parts, "commute").map(({ search_id }) => search_id),
    ["201", "202"],
  );
  assertEquals(findSavedSearchGroup(parts, "commute/2"), [parts[1]]);
  assertEquals(findSavedSearchGroup(parts, "201"), [parts[0]]);
});
