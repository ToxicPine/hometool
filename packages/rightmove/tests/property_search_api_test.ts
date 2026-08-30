import { assertEquals, assertRejects } from "@std/assert";
import { stringify } from "devalue";
import {
  fetchPropertyDetails,
  lookupLocations,
  mergeSearchResults,
  searchListings,
} from "../lib/property_search_api.ts";
import { RightmoveError } from "../lib/http.ts";
import { searchResponseSchema } from "../lib/schemas.ts";
import { fixture, mockClient } from "./helpers.ts";

Deno.test("searchListings builds the recorded query and parses results", async () => {
  let requested: URL | undefined;
  const client = mockClient((url) => {
    requested = url;
    return new Response(fixture("search_response.json"));
  });
  const page = await searchListings(client, "REGION^274", "BUY", 24, {
    minPrice: 200000,
    minBedrooms: 2,
    sortType: 2,
    propertyTypes: ["detached", "semi-detached"],
    includeSSTC: true,
  });
  assertEquals(requested?.pathname, "/api/property-search/listing/search");
  assertEquals(requested?.searchParams.get("locationIdentifier"), "REGION^274");
  assertEquals(requested?.searchParams.get("channel"), "BUY");
  assertEquals(requested?.searchParams.get("index"), "24");
  assertEquals(requested?.searchParams.get("minPrice"), "200000");
  assertEquals(requested?.searchParams.get("sortType"), "2");
  assertEquals(
    requested?.searchParams.get("propertyTypes"),
    "detached,semi-detached",
  );
  // the site posts both includeSSTC=true and _includeSSTC=on; only the first
  // one actually widens the result set, so that is the one we send
  assertEquals(requested?.searchParams.get("includeSSTC"), "true");
  assertEquals(requested?.searchParams.get("_includeSSTC"), null);
  assertEquals(page.resultCount, 975);
  assertEquals(page.properties.length, 2);
});

// toFixed(1) would send the quarter mile as "0.3", which is not in
// Rightmove's radius vocabulary; whole and half miles keep one decimal.
Deno.test("every advertised radius survives serialization", async () => {
  const sent: (string | null)[] = [];
  const client = mockClient((url) => {
    sent.push(url.searchParams.get("radius"));
    return new Response(fixture("search_response.json"));
  });
  for (const radius of [0, 0.25, 0.5, 1, 3]) {
    await searchListings(client, "REGION^274", "BUY", 0, { radius });
  }
  assertEquals(sent, ["0.0", "0.25", "0.5", "1.0", "3.0"]);
});

Deno.test("the session cookie stays on the main origin", async () => {
  const cookies: (string | undefined)[] = [];
  const client = mockClient((url, init) => {
    cookies.push(
      (init?.headers as Record<string, string> | undefined)?.cookie,
    );
    return new Response(
      url.pathname === "/typeahead"
        ? fixture("typeahead.json")
        : fixture("search_response.json"),
    );
  });
  await searchListings(client, "REGION^274", "BUY", 0, {});
  await lookupLocations(client, "Cambridge", 10);
  assertEquals(cookies, ["sso2=test-token", undefined]);
});

Deno.test("a rent search asks for let-agreed, never sold-STC", async () => {
  let requested: URL | undefined;
  const client = mockClient((url) => {
    requested = url;
    return new Response(fixture("search_response.json"));
  });
  await searchListings(client, "REGION^274", "RENT", 0, {
    includeLetAgreed: true,
  });
  assertEquals(requested?.searchParams.get("channel"), "RENT");
  assertEquals(requested?.searchParams.get("includeLetAgreed"), "true");
  assertEquals(requested?.searchParams.get("includeSSTC"), null);
});

Deno.test("searchListings surfaces the recorded 400 notFound error", async () => {
  const client = mockClient(() =>
    new Response('{"notFound":true}', { status: 400 })
  );
  await assertRejects(
    () => searchListings(client, "NONSENSE", "BUY", 0, {}),
    RightmoveError,
    "rejected the search",
  );
});

Deno.test("searchListings rejects malformed response bodies", async () => {
  const client = mockClient(() => new Response('{"unexpected":[]}'));
  await assertRejects(
    () => searchListings(client, "REGION^274", "BUY", 0, {}),
    RightmoveError,
    "unexpected search shape",
  );
});

Deno.test("lookupLocations parses typeahead matches", async () => {
  const client = mockClient((url) => {
    assertEquals(url.origin, "https://los.invalid");
    assertEquals(url.searchParams.get("query"), "Cambridge");
    return new Response(fixture("typeahead.json"));
  });
  const matches = await lookupLocations(client, "Cambridge", 10);
  assertEquals(matches[0].locationIdentifier, "REGION^274");
});

Deno.test("fetchPropertyDetails decodes an embedded page model", async () => {
  const model = {
    data: stringify({
      propertyData: JSON.parse(fixture("property_data.json")),
    }),
    encoding: "on",
  };
  const client = mockClient((url) => {
    assertEquals(url.pathname, "/properties/92408700");
    return new Response(
      `<html><script>window.__PAGE_MODEL = ${
        JSON.stringify(model)
      };</script></html>`,
    );
  });
  const property = await fetchPropertyDetails(client, 92408700);
  assertEquals(property.id, "92408700");
  assertEquals(property.prices?.primaryPrice, "£880,000");
});

Deno.test("fetchPropertyDetails maps 410 Gone to a clear error", async () => {
  const client = mockClient(() => new Response("gone", { status: 410 }));
  await assertRejects(
    () => fetchPropertyDetails(client, 1),
    RightmoveError,
    "no longer listed",
  );
});

Deno.test("mergeSearchResults de-duplicates by listing id", () => {
  const page = searchResponseSchema.parse(
    JSON.parse(fixture("search_response.json")),
  );
  const merged = mergeSearchResults([page, page]);
  assertEquals(merged.length, page.properties.length);
});
