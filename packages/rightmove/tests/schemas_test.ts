import { assertEquals } from "@std/assert";
import {
  drawnAreasResponseSchema,
  listingSummarySchema,
  propertyDetailsSchema,
  searchResponseSchema,
  typeaheadResponseSchema,
} from "../lib/schemas.ts";
import { fixture } from "./helpers.ts";

function parseFixture(name: string): unknown {
  return JSON.parse(fixture(name));
}

Deno.test("searchResponseSchema validates a recorded search response", () => {
  const page = searchResponseSchema.parse(
    parseFixture("search_response.json"),
  );
  assertEquals(page.resultCount, 975);
  assertEquals(page.pagination.total, 41);
  assertEquals(page.pagination.next, 48);
  assertEquals(page.properties.length, 2);
  assertEquals(page.properties[1].id, 87623418);
  assertEquals(page.properties[1].price?.amount, 1595000);
});

Deno.test("listingSummarySchema accepts channels beyond BUY/RENT", () => {
  const recorded = JSON.parse(fixture("search_response.json"));
  const listing = { ...recorded.properties[0], channel: "COMMERCIAL_BUY" };
  const parsed = listingSummarySchema.safeParse(listing);
  assertEquals(parsed.success, true);
  assertEquals(
    listingSummarySchema.safeParse({ ...listing, channel: "nope" }).success,
    false,
  );
});

Deno.test("typeaheadResponseSchema derives location identifiers", () => {
  const { matches } = typeaheadResponseSchema.parse(
    parseFixture("typeahead.json"),
  );
  assertEquals(matches[0].locationIdentifier, "REGION^274");
  assertEquals(matches[1].locationIdentifier, "STATION^1703");
});

Deno.test("propertyDetailsSchema validates a recorded property record", () => {
  const property = propertyDetailsSchema.parse(
    parseFixture("property_data.json"),
  );
  assertEquals(property.id, "92408700");
  assertEquals(property.tenure?.tenureType, "FREEHOLD");
  assertEquals(property.address?.outcode, "CB3");
});

Deno.test("drawnAreasResponseSchema validates a recorded listing", () => {
  const { response } = drawnAreasResponseSchema.parse(
    parseFixture("drawn_areas.json"),
  );
  assertEquals(response.drawnAreas.length, 3);
  assertEquals(response.drawnAreas[0].name, "hometool-test-area");
});
