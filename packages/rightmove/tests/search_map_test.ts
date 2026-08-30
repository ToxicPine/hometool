import { assertEquals } from "@std/assert";
import { listingToFeature } from "../commands/search_map.ts";
import { listingSummarySchema } from "../lib/schemas.ts";
import { fixture } from "./helpers.ts";

function recordedListing(overrides: Record<string, unknown> = {}) {
  const recorded = JSON.parse(fixture("search_response.json"));
  return listingSummarySchema.parse({
    ...recorded.properties[0],
    ...overrides,
  });
}

Deno.test("every point is typed as a property", () => {
  const properties = listingToFeature(recordedListing())?.properties;

  assertEquals(properties?.type, "Property");
});

Deno.test("the listing's own metadata rides along untouched", () => {
  const listing = recordedListing({ propertySubType: "Maisonette" });
  const { location: _location, ...expected } = listing;
  const { type: _type, ...carried } = listingToFeature(listing)
    ?.properties as Record<string, unknown>;

  assertEquals(carried, expected);
});

Deno.test("listings without coordinates stay unplaced", () => {
  assertEquals(
    listingToFeature(recordedListing({ location: null })),
    undefined,
  );
});
