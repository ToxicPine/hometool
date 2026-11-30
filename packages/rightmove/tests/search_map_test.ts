import { test } from "bun:test";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { assertEquals, assertRejects } from "../../../tests/assert.ts";
import type { Feature } from "geojson";
import { CliError } from "@hometool/cli/error";
import { decodePolyline } from "../lib/polyline.ts";
import { listingToFeature, searchMap } from "../commands/search_map.ts";
import { listingSummarySchema } from "../lib/schemas.ts";
import {
  type FakeRightmove,
  fakeRightmove,
  fixture,
  runCommand,
} from "./helpers.ts";

const recorded = JSON.parse(fixture("search_response.json"));

function recordedListing(overrides: Record<string, unknown> = {}) {
  return listingSummarySchema.parse({
    ...recorded.properties[0],
    ...overrides,
  });
}

test("every point has a source-qualified property type", () => {
  const properties = listingToFeature(recordedListing())?.properties;

  assertEquals(properties?.type, "Property - Rightmove");
});

test("the listing's own metadata rides along untouched", () => {
  const listing = recordedListing({ propertySubType: "Maisonette" });
  const { location: _location, ...expected } = listing;
  const { type: _type, ...carried } = listingToFeature(listing)
    ?.properties as Record<string, unknown>;

  assertEquals(carried, expected);
});

test("listings without coordinates stay unplaced", () => {
  assertEquals(
    listingToFeature(recordedListing({ location: null })),
    undefined,
  );
});

// The rest runs the command as the CLI would: real files in a temp directory,
// against a local stand-in for Rightmove serving the recorded listings.

interface MapRun {
  sources: unknown[] | undefined;
  featureIds: string[];
  notes: string;
}

async function runSearchMap(
  rightmove: FakeRightmove,
  options: Record<string, string[]>,
  outputFile: string,
): Promise<MapRun> {
  const run = await runCommand(searchMap, rightmove, options, [outputFile]);
  assertEquals(run.code, 0);
  assertEquals(run.stdout, "");
  const output = JSON.parse(await readFile(outputFile, "utf8"));
  return {
    sources: output.sources,
    featureIds: output.features.map(({ id }: Feature) => String(id)),
    notes: run.stderr,
  };
}

function areaFile(features: unknown[], metadata: Record<string, unknown> = {}) {
  return JSON.stringify({ ...metadata, type: "FeatureCollection", features });
}

const cambridge = {
  type: "Feature",
  id: "core",
  properties: {},
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [0.09, 52.22],
        [0.15, 52.22],
        [0.12, 52.18],
        [0.09, 52.22],
      ],
    ],
  },
};

const landmark = {
  type: "Feature",
  id: "landmark:kings-college",
  properties: { name: "King's College" },
  geometry: { type: "Point", coordinates: [0.1174, 52.2043] },
};

const soldLastTime = {
  type: "Feature",
  id: "rightmove:11111111",
  properties: { type: "Property - Rightmove" },
  geometry: { type: "Point", coordinates: [0.12, 52.2] },
};

const staleNote =
  "note: 1 point(s) from an earlier run no longer match this search and were removed\n";

test("a re-run refreshes the points it owns and keeps the rest", async () => {
  const rightmove = fakeRightmove();
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  const areas = `${dir}/areas.json`;
  const out = `${dir}/map.json`;
  await writeFile(
    areas,
    areaFile([cambridge, landmark, soldLastTime], { name: "cambridge" }),
  );
  try {
    {
      // "the first run places every listing it can"

      const run = await runSearchMap(
        rightmove,
        { region: [`${areas}#core`] },
        out,
      );
      assertEquals(run.featureIds, [
        "core",
        "landmark:kings-college",
        "rightmove:92408700",
        "rightmove:87623418",
      ]);
      assertEquals(run.sources, [{ name: "cambridge" }]);
      // the point an earlier run left behind is not carried forward
      assertEquals(run.notes, staleNote);
    }

    {
      // "a listing that stops matching leaves the map"

      rightmove.serveListings([92408700]);
      const run = await runSearchMap(
        rightmove,
        { region: [`${out}#core`] },
        out,
      );
      assertEquals(run.featureIds, [
        "core",
        "landmark:kings-college",
        "rightmove:92408700",
      ]);
      assertEquals(run.notes, staleNote);
    }

    {
      // "re-running does not nest the sources deeper"

      const run = await runSearchMap(
        rightmove,
        { region: [`${out}#core`] },
        out,
      );
      assertEquals(run.sources, [{ name: "cambridge" }]);
      assertEquals(run.notes, "");
    }
  } finally {
    await rightmove.shutdown();
    await rm(dir, { recursive: true });
  }
});

test("input files that share a feature id are refused", async () => {
  const rightmove = fakeRightmove();
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const first = `${dir}/first.json`;
    const second = `${dir}/second.json`;
    await writeFile(first, areaFile([cambridge]));
    await writeFile(second, areaFile([cambridge]));
    await assertRejects(
      () =>
        runSearchMap(
          rightmove,
          { region: [`${first}#core`, `${second}#core`] },
          `${dir}/map.json`,
        ),
      CliError,
      'duplicate feature id "core" across input files',
    );
  } finally {
    await rightmove.shutdown();
    await rm(dir, { recursive: true });
  }
});

test("a failed search leaves no perimeter on the account", async () => {
  const rightmove = fakeRightmove();
  rightmove.failSearches();
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  const out = `${dir}/map.json`;
  try {
    const areas = `${dir}/areas.json`;
    await writeFile(areas, areaFile([cambridge]));
    await assertRejects(
      () =>
        runSearchMap(
          rightmove,
          { region: [`${areas}#core`], "save-as": ["cambridge"] },
          out,
        ),
      CliError,
      "search failed: 500",
    );
    assertEquals(rightmove.savedAreas, []);
    assertEquals(await stat(out).catch(() => undefined), undefined);
  } finally {
    await rightmove.shutdown();
    await rm(dir, { recursive: true });
  }
});

test("--save-as stores the polygons once the map is written", async () => {
  const rightmove = fakeRightmove();
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const areas = `${dir}/areas.json`;
    await writeFile(areas, areaFile([cambridge]));
    const run = await runSearchMap(
      rightmove,
      { region: [`${areas}#core`], "save-as": ["cambridge"] },
      `${dir}/map.json`,
    );
    assertEquals(run.featureIds.length, 3);
    assertEquals(
      rightmove.savedAreas.map(({ name, polygons }) => ({
        name,
        polygons,
      })),
      [{ name: "cambridge", polygons: ["_fv}HoqP?_vJ~xFnzD_yFnzD"] }],
    );
  } finally {
    await rightmove.shutdown();
    await rm(dir, { recursive: true });
  }
});

test("a holed region searches its outer ring and drops listings in the hole", async () => {
  const rightmove = fakeRightmove();
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const areas = `${dir}/areas.json`;
    const out = `${dir}/map.json`;
    const regionWithHole = {
      ...cambridge,
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [0.09, 52.18],
            [0.15, 52.18],
            [0.15, 52.23],
            [0.09, 52.23],
            [0.09, 52.18],
          ],
          [
            [0.1, 52.19],
            [0.12, 52.19],
            [0.12, 52.2],
            [0.1, 52.2],
            [0.1, 52.19],
          ],
        ],
      },
    };
    await writeFile(areas, areaFile([regionWithHole]));

    const run = await runSearchMap(
      rightmove,
      { region: [`${areas}#core`] },
      out,
    );

    assertEquals(run.featureIds, ["core", "rightmove:87623418"]);
    assertEquals(run.notes, "");
  } finally {
    await rightmove.shutdown();
    await rm(dir, { recursive: true });
  }
});

test("a collapsed region keeps inside listings and filters its enclosing rectangle", async () => {
  const rightmove = fakeRightmove();
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const listing = recordedListing();
    const { latitude: lat, longitude: lng } = listing.location!;
    const region = {
      ...cambridge,
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [lng - 0.0000001, lat - 0.0000001],
            [lng + 0.0000001, lat - 0.0000001],
            [lng + 0.0000001, lat + 0.0000001],
            [lng - 0.0000001, lat + 0.0000001],
            [lng - 0.0000001, lat - 0.0000001],
          ],
        ],
      },
    };
    const areas = `${dir}/areas.json`;
    const out = `${dir}/map.json`;
    await writeFile(areas, areaFile([region]));
    const run = await runSearchMap(
      rightmove,
      {
        region: [areas],
        "save-as": ["tiny"],
      },
      out,
    );
    assertEquals(run.featureIds, ["core", `rightmove:${listing.id}`]);
    assertEquals(run.notes.includes("1 polygon(s) collapsed"), true);
    const output = JSON.parse(await readFile(out, "utf8"));
    assertEquals(output.features[0], region);
    // --save-as uses the same searchable rectangle, not the collapsed input.
    assertEquals(
      new Set(
        decodePolyline(rightmove.savedAreas[0].polygons[0]).map((point) =>
          point.join(","),
        ),
      ).size,
      4,
    );
  } finally {
    await rightmove.shutdown();
    await rm(dir, { recursive: true });
  }
});
