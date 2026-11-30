import { assertEquals, assertRejects } from "@std/assert";
import {
  copySearch,
  createSearch,
  fetchAdvertDetail,
  fetchAllSearchPages,
  fetchSearchPage,
  fetchSearchPages,
  lookupLocations,
  mergeSearchResults,
  resultsResource,
} from "../lib/search_api.ts";
import { SpareroomError } from "../lib/http.ts";
import { searchResponseSchema } from "../lib/schemas.ts";
import { fixture, mockClient } from "./helpers.ts";

Deno.test("createSearch builds the form's query and reads the redirect", async () => {
  let requested: URL | undefined;
  const client = mockClient((url) => {
    requested = url;
    return new Response(null, {
      status: 302,
      headers: { location: "/flatshare/?search_id=1485851642&" },
    });
  });
  const searchId = await createSearch(client, "offered", "Hackney", 2, {
    max_rent: "900",
    per: "pcm",
  });
  assertEquals(searchId, "1485851642");
  assertEquals(requested?.pathname, "/flatshare/search.pl");
  assertEquals(requested?.searchParams.get("action"), "search");
  assertEquals(requested?.searchParams.get("flatshare_type"), "offered");
  assertEquals(requested?.searchParams.get("search"), "Hackney");
  assertEquals(requested?.searchParams.get("location_type"), "area");
  assertEquals(requested?.searchParams.get("miles_from_max"), "2");
  assertEquals(requested?.searchParams.get("max_rent"), "900");
});

// wanted and buddyup searches redirect to the flatmates results page; the
// search id is carried the same way
Deno.test("createSearch reads a flatmates redirect too", async () => {
  const client = mockClient(() =>
    new Response(null, {
      status: 302,
      headers: {
        location:
          "https://spareroom.invalid/flatmate/flatmates.pl?search_id=99&",
      },
    })
  );
  assertEquals(
    await createSearch(client, "buddyup", "Hackney", undefined, {}),
    "99",
  );
});

Deno.test("createSearch treats a re-rendered form as an unknown location", async () => {
  const client = mockClient(() => new Response("<html>choose one</html>"));
  await assertRejects(
    () => createSearch(client, "offered", "Nowhereshire", undefined, {}),
    SpareroomError,
    "did not recognise",
  );
});

Deno.test("copySearch sends map bounds and reads the cloned id", async () => {
  let requested: URL | undefined;
  const client = mockClient((url) => {
    requested = url;
    return new Response(null, {
      status: 302,
      headers: { location: "/flatshare/?search_id=456&sort_by=" },
    });
  });
  assertEquals(
    await copySearch(client, "123", {
      latitude: "51.5",
      longitude: "-0.05",
      latitude_delta: "0.04",
      longitude_delta: "0.06",
    }),
    "456",
  );
  assertEquals(requested?.pathname, "/flatshare/search_copy_n_edit.pl");
  assertEquals(requested?.searchParams.get("search_id"), "123");
  assertEquals(requested?.searchParams.get("latitude_delta"), "0.04");
});

Deno.test("resultsResource sends people searches to flatmates", () => {
  assertEquals(resultsResource("offered"), "flatshares");
  assertEquals(resultsResource("wanted"), "flatmates");
  assertEquals(resultsResource("buddyup"), "flatmates");
});

Deno.test("fetchSearchPage asks the API origin with the search id", async () => {
  let requested: URL | undefined;
  const client = mockClient((url) => {
    requested = url;
    return new Response(fixture("search_response.json"));
  });
  const page = await fetchSearchPage(
    client,
    "flatshares",
    { searchId: "123" },
    2,
    50,
  );
  assertEquals(requested?.origin, "https://api.spareroom.invalid");
  assertEquals(requested?.pathname, "/flatshares");
  assertEquals(requested?.searchParams.get("format"), "json");
  assertEquals(requested?.searchParams.get("search_id"), "123");
  assertEquals(requested?.searchParams.get("page"), "2");
  assertEquals(requested?.searchParams.get("max_per_page"), "50");
  assertEquals(page.count, 3);
  assertEquals(page.results.length, 3);
});

Deno.test("fetchSearchPage retains rate-limit retry metadata", async () => {
  const client = mockClient(() =>
    new Response("slow down", {
      status: 429,
      headers: { "retry-after": "25" },
    })
  );
  const error = await assertRejects(
    () => fetchSearchPage(client, "flatshares", { searchId: "123" }, 1, 50),
    SpareroomError,
  );
  assertEquals(typeof error.retryAfter, "string");
});

Deno.test("fetchSearchPage passes stateless parameters through", async () => {
  let requested: URL | undefined;
  const client = mockClient((url) => {
    requested = url;
    return new Response(fixture("search_response.json"));
  });
  await fetchSearchPage(
    client,
    "flatshares",
    { params: { latitude: "51.5", longitude: "-0.05", max_rent: "900" } },
    1,
    100,
  );
  assertEquals(requested?.searchParams.get("latitude"), "51.5");
  assertEquals(requested?.searchParams.get("max_rent"), "900");
  assertEquals(requested?.searchParams.get("search_id"), null);
});

Deno.test("the session cookie goes to both configured origins only", async () => {
  const cookies: (string | undefined)[] = [];
  const client = mockClient((_url, init) => {
    cookies.push(
      (init?.headers as Record<string, string> | undefined)?.cookie,
    );
    return new Response(fixture("search_response.json"));
  });
  await fetchSearchPage(client, "flatshares", { searchId: "1" }, 1, 10);
  assertEquals(cookies, ["session_key=test-key; session_id=test-id"]);
});

Deno.test("fetchSearchPages stops at the last page", async () => {
  let calls = 0;
  const client = mockClient(() => {
    calls++;
    // the fixture reports a single page
    return new Response(fixture("search_response.json"));
  });
  const pages = await fetchSearchPages(
    client,
    "flatshares",
    { searchId: "1" },
    1,
    5,
    10,
  );
  assertEquals(calls, 1);
  assertEquals(pages.length, 1);
});

Deno.test("fetchAllSearchPages walks until the answer is complete", async () => {
  const requestedPages: string[] = [];
  const client = mockClient((url) => {
    const page = url.searchParams.get("page") ?? "1";
    requestedPages.push(page);
    return Response.json({
      success: 1,
      page: Number(page),
      pages: 2,
      count: 2,
      results: page === "1" ? [{ advert_id: "1" }] : [{ advert_id: "2" }],
    });
  });
  const pages = await fetchAllSearchPages(
    client,
    "flatshares",
    { params: { latitude: "51.5" } },
    2,
  );
  assertEquals(requestedPages, ["1", "2"]);
  assertEquals(mergeSearchResults(pages).map(({ advert_id }) => advert_id), [
    "1",
    "2",
  ]);
});

Deno.test("fetchAllSearchPages refuses pagination that stops advancing", async () => {
  const client = mockClient(() =>
    Response.json({
      success: 1,
      page: 1,
      results: [{ advert_id: "1" }, { advert_id: "2" }],
    })
  );
  await assertRejects(
    () =>
      fetchAllSearchPages(
        client,
        "flatshares",
        { params: { latitude: "51.5" } },
        2,
      ),
    SpareroomError,
    "pagination did not advance",
  );
});

Deno.test("a search that matches nothing parses as an empty search", async () => {
  const client = mockClient(() =>
    new Response(fixture("search_no_results.json"))
  );
  const page = await fetchSearchPage(
    client,
    "flatshares",
    { searchId: "1" },
    1,
    10,
  );
  assertEquals(page.count, 0);
  assertEquals(page.results, []);
  assertEquals(page.pages, 0);
});

Deno.test("a signed-out answer is reported as a rejected session", async () => {
  const client = mockClient(() =>
    Response.json({
      error: "You must be logged in to view your messages",
      response_id: 600,
    })
  );
  const error = await assertRejects(
    () => fetchSearchPage(client, "flatshares", { searchId: "1" }, 1, 10),
    SpareroomError,
    "rejected the session",
  );
  assertEquals(error.exitCode, 3);
});

Deno.test("mergeSearchResults de-duplicates by advert id", () => {
  const page = searchResponseSchema.parse(
    JSON.parse(fixture("search_response.json")),
  );
  assertEquals(page.results[0].available_from, "2026-09-23");
  const merged = mergeSearchResults([page, page]);
  assertEquals(merged.length, page.results.length);
});

Deno.test("fetchAdvertDetail asks for the ad type and parses the summary", async () => {
  let requested: URL | undefined;
  const client = mockClient((url) => {
    requested = url;
    return new Response(fixture("detail_response.json"));
  });
  const detail = await fetchAdvertDetail(client, "18170073", "offered");
  assertEquals(requested?.pathname, "/flatshare/flatshare_detail.pl");
  assertEquals(requested?.searchParams.get("flatshare_id"), "18170073");
  assertEquals(requested?.searchParams.get("ad_type"), "offered");
  assertEquals(detail.advert_id, "18170073");
  assertEquals(detail.advertiser_name, "Odette");
});

Deno.test("fetchAdvertDetail maps 404 to a clear error", async () => {
  const client = mockClient(() => new Response("gone", { status: 404 }));
  const error = await assertRejects(
    () => fetchAdvertDetail(client, "1", "offered"),
    SpareroomError,
    "no longer listed",
  );
  assertEquals(error.exitCode, 4);
});

Deno.test("lookupLocations parses autocompleter matches", async () => {
  const client = mockClient((url) => {
    assertEquals(url.pathname, "/autocompleter.pl");
    assertEquals(url.searchParams.get("q"), "hackney");
    assertEquals(url.searchParams.get("format"), "json");
    return new Response(fixture("autocompleter.json"));
  });
  const matches = await lookupLocations(client, "hackney", 10);
  assertEquals(matches[0].search_string, "Hackney");
});
