import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import {
  createSavedSearch,
  deleteSavedSearch,
  findSavedSearch,
  listSavedSearches,
  requireNameAvailable,
} from "../lib/saved_search_api.ts";
import { SpareroomError } from "../lib/http.ts";
import { savedSearchesResponseSchema } from "../lib/schemas.ts";
import { fixture, mockClient } from "./helpers.ts";

const recorded = savedSearchesResponseSchema.parse(
  JSON.parse(fixture("saved_searches.json")),
).saved_searches;

Deno.test("listSavedSearches asks per type and de-duplicates the answers", async () => {
  const asked: (string | null)[] = [];
  const client = mockClient((url) => {
    asked.push(url.searchParams.get("search_type"));
    // wanted and buddyup answer with the same person-search entries
    return new Response(fixture("saved_searches.json"));
  });
  const savedSearches = await listSavedSearches(client);
  assertEquals(asked, ["offered", "wanted", "buddyup"]);
  assertEquals(savedSearches.length, 2);
});

Deno.test("requireNameAvailable rejects a taken name", () => {
  requireNameAvailable(recorded, "fresh-name");
  assertThrows(
    () => requireNameAvailable(recorded, "hometool-test"),
    SpareroomError,
    "already exists",
  );
});

Deno.test("findSavedSearch answers by name or id and never guesses", () => {
  assertEquals(findSavedSearch(recorded, "E26HR").search_id, "1396949965");
  assertEquals(
    findSavedSearch(recorded, "1485851642").search_name,
    "hometool-test",
  );
  const error = assertThrows(
    () => findSavedSearch(recorded, "nope"),
    SpareroomError,
    "no saved search",
  );
  assertEquals(error.exitCode, 4);
  assertThrows(
    () => findSavedSearch([...recorded, recorded[0]], "hometool-test"),
    SpareroomError,
    "use the search_id",
  );
});

Deno.test("createSavedSearch overrides the site's alert defaults", async () => {
  let requested: URL | undefined;
  const client = mockClient((url) => {
    requested = url;
    return Response.json({
      saved_searches: [{
        search_id: "123",
        search_name: "my search",
        search_type: "offered",
      }],
    });
  });
  await createSavedSearch(client, "123", "offered", "my search", {
    daily: false,
    instant: true,
  });
  assertEquals(requested?.pathname, "/flatshare/savesearch.pl");
  assertEquals(requested?.searchParams.get("search_id"), "123");
  assertEquals(requested?.searchParams.get("search_name"), "my search");
  assertEquals(
    requested?.searchParams.get("override_default_alert_preferences"),
    "Y",
  );
  assertEquals(requested?.searchParams.get("emailnotify"), null);
  assertEquals(requested?.searchParams.get("emailnotify_justin"), "Y");
});

Deno.test("deleteSavedSearch names the search and its type", async () => {
  let requested: URL | undefined;
  const client = mockClient((url) => {
    requested = url;
    return Response.json({ saved_searches: [] });
  });
  await deleteSavedSearch(client, recorded[1]);
  assertEquals(requested?.searchParams.get("delete"), "1");
  assertEquals(requested?.searchParams.get("search_id"), "1396949965");
  assertEquals(requested?.searchParams.get("search_type"), "offered");
});

// The listing in the answer is the receipt: a 200 that does not reflect
// the write is a failure, not a success with a strange body.
Deno.test("mutations distrust an answer that does not reflect the write", async () => {
  const unchanged = () => Response.json({ saved_searches: recorded });
  await assertRejects(
    () =>
      createSavedSearch(mockClient(unchanged), "9", "offered", "brand new", {
        daily: false,
        instant: false,
      }),
    SpareroomError,
    "did not save",
  );
  await assertRejects(
    () => deleteSavedSearch(mockClient(unchanged), recorded[0]),
    SpareroomError,
    "did not delete",
  );
});

Deno.test("a signed-out saved search listing is a rejected session", async () => {
  const client = mockClient(() =>
    Response.json({
      response: "You need to be logged in to use saved searches",
      response_id: 600,
      response_type: "error",
      error: "You need to be logged in to use saved searches",
    })
  );
  const error = await assertRejects(
    () => listSavedSearches(client),
    SpareroomError,
    "rejected the session",
  );
  assertEquals(error.exitCode, 3);
});
