import { test } from "bun:test";
import { assertEquals, assertRejects } from "../../../tests/assert.ts";
import { savedMapBoxParams, saveMapSearches } from "../lib/saved_map_search.ts";
import { searchResponseSchema } from "../lib/schemas.ts";
import { mockClient } from "./helpers.ts";

test("saved map bounds contain a skinny source box", () => {
  const params = savedMapBoxParams({
    latitude: 51.55,
    longitude: -0.05,
    latitudeDelta: 0.04,
    longitudeDelta: 0.01,
  });
  assertEquals(params.latitude, "51.55");
  assertEquals(params.longitude, "-0.05");
  assertEquals(Number(params.latitude_delta) > 0.04, true);
  assertEquals(Number(params.longitude_delta) > 0.04 * 1.61, true);
});

test("a failed multipart save rolls back earlier parts", async () => {
  let nextId = 10;
  const copiedLocations = new Map<string, Record<string, string>>();
  const saved: Record<string, string>[] = [];
  const deleted: string[] = [];
  const client = mockClient((url) => {
    if (url.pathname === "/flatshare/search.pl") {
      return new Response(null, {
        status: 302,
        headers: { location: "/flatshare/?search_id=seed" },
      });
    }
    if (url.pathname === "/flatshare/search_copy_n_edit.pl") {
      const id = String(nextId++);
      copiedLocations.set(id, {
        latitude: url.searchParams.get("latitude") ?? "",
        longitude: url.searchParams.get("longitude") ?? "",
        latitude_delta: url.searchParams.get("latitude_delta") ?? "",
        longitude_delta: url.searchParams.get("longitude_delta") ?? "",
      });
      return new Response(null, {
        status: 302,
        headers: { location: `/flatshare/?search_id=${id}` },
      });
    }
    if (url.pathname === "/flatshares") {
      return Response.json({
        success: 1,
        page: 1,
        pages: 0,
        results: [],
        location_info: copiedLocations.get(
          url.searchParams.get("search_id") ?? "",
        ),
      });
    }
    const id = url.searchParams.get("search_id") ?? "";
    if (url.searchParams.get("delete") === "1") {
      deleted.push(id);
      saved.splice(
        saved.findIndex(({ search_id }) => search_id === id),
        1,
      );
    } else {
      const name = url.searchParams.get("search_name");
      if (name?.endsWith("/1")) {
        saved.push({
          search_id: id,
          search_name: name,
          search_type: "offered",
        });
      }
    }
    return Response.json({ saved_searches: saved });
  });
  const pages = [
    searchResponseSchema.parse({
      success: 1,
      results: [{ advert_id: "1", postcode: "E9" }],
    }),
  ];
  await assertRejects(() =>
    saveMapSearches(
      client,
      "commute",
      [
        {
          latitude: 51.5,
          longitude: -0.05,
          latitudeDelta: 0.01,
          longitudeDelta: 0.01,
        },
        {
          latitude: 51.6,
          longitude: -0.05,
          latitudeDelta: 0.01,
          longitudeDelta: 0.01,
        },
      ],
      pages,
      {},
      { daily: false, instant: false },
    ),
  );
  assertEquals(saved, []);
  assertEquals(deleted, ["10"]);
});
