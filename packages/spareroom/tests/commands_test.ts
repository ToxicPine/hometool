import { test } from "bun:test";
import { readFile, rm, writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { assertEquals, assertStringIncludes } from "../../../tests/assert.ts";
import { messageReply } from "../commands/message_reply.ts";
import { messageSend } from "../commands/message_send.ts";
import { savedSearchCreate } from "../commands/saved_search_create.ts";
import { savedSearchDelete } from "../commands/saved_search_delete.ts";
import { search } from "../commands/search.ts";
import { listingToFeature, searchMap } from "../commands/search_map.ts";
import { listingSummarySchema } from "../lib/schemas.ts";
import { fakeSpareroom, runCommand } from "./helpers.ts";

test("search creates the search and prints the merged page", async () => {
  const spareroom = fakeSpareroom();
  try {
    const run = await runCommand(search, spareroom, {
      where: ["Hackney"],
      "max-rent": ["900"],
    });
    assertEquals(run.code, 0);
    const output = JSON.parse(run.stdout);
    assertEquals(output.adType, "offered");
    assertEquals(output.results.length, 3);
    assertEquals(output.searchId, "1485851642");
    const created = spareroom.searchesCreated[0];
    assertEquals(created.searchParams.get("max_rent"), "900");
    assertEquals(created.searchParams.get("per"), "pcm");
  } finally {
    await spareroom.shutdown();
  }
});

// The region is a triangle inside the box around it: the search answers
// with everything in the box, and only what is inside the triangle stays.
const regionFile = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      id: "iso",
      properties: { type: "Isochrone" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-0.048, 51.544],
            [-0.038, 51.544],
            [-0.043, 51.55],
            [-0.048, 51.544],
          ],
        ],
      },
    },
  ],
};

test("search-map points preserve SpareRoom listing metadata", () => {
  const listing = listingSummarySchema.parse({
    advert_id: "123",
    ad_type: "offered",
    accom_type: "Double room",
    property_type: "Flat",
    latitude: "51.5",
    longitude: "-0.1",
    api_field_added_later: "kept",
  });
  const properties = listingToFeature(listing)?.properties;
  assertEquals(properties?.type, "Property - SpareRoom");
  assertEquals(properties?.ad_type, "offered");
  assertEquals(properties?.accom_type, "Double room");
  assertEquals(properties?.property_type, "Flat");
  assertEquals(properties?.api_field_added_later, "kept");
});

test("search-map keeps only listings inside the region", async () => {
  const spareroom = fakeSpareroom();
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const regionPath = `${dir}/region.geojson`;
    const outputPath = `${dir}/out.geojson`;
    await writeFile(regionPath, JSON.stringify(regionFile));
    const run = await runCommand(
      searchMap,
      spareroom,
      { region: [regionPath] },
      [outputPath],
    );
    assertEquals(run.code, 0);
    const output = JSON.parse(await readFile(outputPath, "utf8"));
    const points = output.features.filter(({ id }: { id: string }) =>
      String(id).startsWith("spareroom:"),
    );
    // 18170073 is inside the triangle; 18399123 is only inside the box;
    // 18400001 has no coordinates and is counted on stderr
    assertEquals(points.length, 1);
    assertEquals(points[0].id, "spareroom:18170073");
    assertEquals(points[0].properties.type, "Property - SpareRoom");
    assertEquals(points[0].geometry.coordinates, [-0.043677, 51.546898]);
    assertEquals(
      output.features.some(({ id }: { id: string }) => id === "iso"),
      true,
    );
    assertStringIncludes(run.stderr, "1 of 3 listings had no coordinates");
  } finally {
    await spareroom.shutdown();
    await rm(dir, { recursive: true });
  }
});

test("search-map refuses people searches", async () => {
  const spareroom = fakeSpareroom();
  try {
    const parsed = searchMap.argsSchema.safeParse({
      options: { region: ["areas.geojson"], type: ["wanted"] },
      positionals: ["out.geojson"],
    });
    assertEquals(parsed.success, false);
  } finally {
    await spareroom.shutdown();
  }
});

test("search-map saves disjoint boxes as one named group", async () => {
  const spareroom = fakeSpareroom();
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const regionPath = `${dir}/region.geojson`;
    const outputPath = `${dir}/out.geojson`;
    await writeFile(
      regionPath,
      JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            id: "islands",
            properties: {},
            geometry: {
              type: "MultiPolygon",
              coordinates: [
                [
                  [
                    [0, 0],
                    [1, 0],
                    [1, 1],
                    [0, 1],
                    [0, 0],
                  ],
                ],
                [
                  [
                    [9, 9],
                    [10, 9],
                    [10, 10],
                    [9, 10],
                    [9, 9],
                  ],
                ],
              ],
            },
          },
        ],
      }),
    );
    const run = await runCommand(
      searchMap,
      spareroom,
      { region: [regionPath], "save-as": ["commute"] },
      [outputPath],
    );
    assertEquals(run.code, 0);
    assertEquals(spareroom.mapSearches.length, 2);
    assertEquals(spareroom.searchesCreated.length, 1);
    assertEquals(spareroom.copiedSearches.length, 2);
    assertEquals(
      spareroom.savedSearches.map(({ search_name }) => search_name),
      ["commute/1", "commute/2"],
    );
  } finally {
    await spareroom.shutdown();
    await rm(dir, { recursive: true });
  }
});

test("saved-search-create names the created search with alerts off", async () => {
  const spareroom = fakeSpareroom();
  try {
    const run = await runCommand(savedSearchCreate, spareroom, {
      where: ["Hackney"],
      name: ["my rooms"],
      "max-rent": ["900"],
    });
    assertEquals(run.code, 0);
    assertEquals(spareroom.savedSearches.length, 1);
    assertEquals(spareroom.savedSearches[0].search_name, "my rooms");
    assertEquals(spareroom.savedSearches[0].daily_email_alerts_activated, "N");
    assertEquals(
      spareroom.savedSearches[0].instant_email_alerts_activated,
      "N",
    );
  } finally {
    await spareroom.shutdown();
  }
});

test("saved-search-create refuses a taken name before creating", async () => {
  const spareroom = fakeSpareroom();
  try {
    await runCommand(savedSearchCreate, spareroom, {
      where: ["Hackney"],
      name: ["twice"],
    });
    const searchesBefore = spareroom.searchesCreated.length;
    let failed: unknown;
    try {
      await runCommand(savedSearchCreate, spareroom, {
        where: ["Hackney"],
        name: ["twice"],
      });
    } catch (error) {
      failed = error;
    }
    assertStringIncludes(String(failed), "already exists");
    assertEquals(spareroom.searchesCreated.length, searchesBefore);
    assertEquals(spareroom.savedSearches.length, 1);
  } finally {
    await spareroom.shutdown();
  }
});

test("saved-search-delete removes by name", async () => {
  const spareroom = fakeSpareroom();
  try {
    await runCommand(savedSearchCreate, spareroom, {
      where: ["Hackney"],
      name: ["short lived"],
    });
    const run = await runCommand(savedSearchDelete, spareroom, {}, [
      "short lived",
    ]);
    assertEquals(run.code, 0);
    assertEquals(spareroom.savedSearches.length, 0);
  } finally {
    await spareroom.shutdown();
  }
});

test("saved-search-delete removes every part of a map-search group", async () => {
  const spareroom = fakeSpareroom();
  try {
    spareroom.savedSearches.push(
      {
        search_id: "201",
        search_name: "commute/1",
        search_type: "offered",
        where: "map box 1",
        daily_email_alerts_activated: "N",
        instant_email_alerts_activated: "N",
      },
      {
        search_id: "202",
        search_name: "commute/2",
        search_type: "offered",
        where: "map box 2",
        daily_email_alerts_activated: "N",
        instant_email_alerts_activated: "N",
      },
    );
    const run = await runCommand(savedSearchDelete, spareroom, {}, ["commute"]);
    assertEquals(run.code, 0);
    assertEquals(spareroom.savedSearches, []);
  } finally {
    await spareroom.shutdown();
  }
});

// Mutations succeed silently: the exit code is the answer, stdout stays
// empty for output that is actually asked for.
test("message-send posts the form and prints nothing", async () => {
  const spareroom = fakeSpareroom();
  try {
    const run = await runCommand(
      messageSend,
      spareroom,
      { message: ["Hi, is the room still available?"] },
      ["18170073"],
    );
    assertEquals(run.code, 0);
    assertEquals(run.stdout, "");
    assertEquals(spareroom.sentMessages.length, 1);
    assertEquals(
      spareroom.sentMessages[0].message,
      "Hi, is the room still available?",
    );
  } finally {
    await spareroom.shutdown();
  }
});

test("message-reply continues the thread through the reply form", async () => {
  const spareroom = fakeSpareroom();
  try {
    const run = await runCommand(
      messageReply,
      spareroom,
      { message: ["Thanks — when can I view?"] },
      ["16481449_18406741"],
    );
    assertEquals(run.code, 0);
    assertEquals(run.stdout, "");
    assertEquals(spareroom.sentReplies.length, 1);
    assertEquals(spareroom.sentReplies[0].formaction, "reply");
    assertEquals(spareroom.sentReplies[0].message_id, "986527509");
  } finally {
    await spareroom.shutdown();
  }
});
