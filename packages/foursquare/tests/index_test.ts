import { test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import {
  assertEquals,
  assertRejects,
  assertStringIncludes,
  assertThrows,
} from "../../../tests/assert.ts";
import type { MultiPolygon, Polygon, Position } from "geojson";
import { CliError } from "@hometool/cli/error";
import { cellRanges, latRow, lonColumn } from "../lib/grid.ts";
import {
  buildIndex,
  decodeIndex,
  encodeIndex,
  type PlaceRecord,
  type PlacesIndex,
  pointsInBox,
  readRecord,
} from "../lib/index_format.ts";
import { matchingCategoryIds, placesWithin } from "../commands/within.ts";
import { loadIndex } from "../lib/load_index.ts";
import {
  categoryTree,
  matchesCategory,
  topLevelCategory,
} from "../lib/category.ts";
import { contains, preparePolygon } from "../lib/polygon.ts";
import { withTempDir, writeIndex } from "./helpers.ts";

const places: PlaceRecord[] = [
  {
    id: "a",
    name: "Cafe",
    latitude: 51.5,
    longitude: -0.1,
    categories: ["Dining and Drinking > Cafe"],
  },
  {
    id: "b",
    name: "Pub",
    latitude: 51.51,
    longitude: -0.11,
    categories: ["Dining and Drinking > Bar > Pub"],
  },
  {
    id: "c",
    name: "Far away",
    latitude: 55,
    longitude: -3,
    categories: ["Retail"],
  },
];

function roundTrip(records: PlaceRecord[]) {
  return decodeIndex(
    encodeIndex(buildIndex(records, ["GB"], "2026-08-30T00:00:00.000Z")),
  );
}

test("a bounding box reads only the cells it covers", () => {
  const index = roundTrip(places);
  const spans = pointsInBox(index, {
    minLatitude: 51.49,
    minLongitude: -0.12,
    maxLatitude: 51.52,
    maxLongitude: -0.09,
  });
  const found = spans
    .flatMap(({ start, end }) =>
      Array.from({ length: end - start }, (_, i) =>
        readRecord(index, start + i),
      ),
    )
    .map((place) => place.id)
    .sort();
  assertEquals(found, ["a", "b"]);
});

test("cell ranges are contiguous per latitude row", () => {
  const ranges = cellRanges({
    minLatitude: 51.5,
    minLongitude: -0.1,
    maxLatitude: 51.52,
    maxLongitude: -0.08,
  });
  assertEquals(ranges.length, latRow(51.52) - latRow(51.5) + 1);
  for (const range of ranges) {
    assertEquals(range.last - range.first, lonColumn(-0.08) - lonColumn(-0.1));
  }
});

test("a hole in the polygon is outside it", () => {
  const prepared = preparePolygon({
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
      [
        [4, 4],
        [6, 4],
        [6, 6],
        [4, 6],
        [4, 4],
      ],
    ],
  });
  assertEquals(contains(prepared, 1, 1), true);
  assertEquals(contains(prepared, 5, 5), false);
  assertEquals(contains(prepared, 20, 20), false);
});

test("a disjoint MultiPolygon keeps both lobes", () => {
  const prepared = preparePolygon({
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
          [10, 10],
          [11, 10],
          [11, 11],
          [10, 11],
          [10, 10],
        ],
      ],
    ],
  });
  assertEquals(contains(prepared, 0.5, 0.5), true);
  assertEquals(contains(prepared, 10.5, 10.5), true);
  assertEquals(contains(prepared, 5, 5), false);
});

// Rewrites the header's JSON in place. The edit must keep its byte length, so
// every section stays exactly where the rest of the header says it is.
function withEditedHeader(
  bytes: Uint8Array,
  edit: (header: string) => string,
): Uint8Array {
  const preamble = new TextDecoder().decode(bytes.subarray(0, 64));
  const start = preamble.indexOf("\n", "HOMETOOL/PLACES\n".length) + 1;
  const length = Number(preamble.slice("HOMETOOL/PLACES\n".length, start - 1));
  const edited = new TextEncoder().encode(
    edit(new TextDecoder().decode(bytes.subarray(start, start + length))),
  );
  assertEquals(edited.length, length, "the edit changed the header's length");
  const copy = new Uint8Array(bytes);
  copy.set(edited, start);
  return copy;
}

test("a corrupt index is rejected rather than misread", () => {
  const decoding = (file: string) => () =>
    decodeIndex(new TextEncoder().encode(file));
  assertThrows(
    decoding("not an index at all"),
    CliError,
    "not a foursquare index file",
  );
  // the magic alone: the header length must not be read from whatever bytes
  // happen to follow it
  assertThrows(
    decoding("HOMETOOL/PLACES\n"),
    CliError,
    "no readable header length",
  );
  assertThrows(
    decoding("HOMETOOL/PLACES\n900\n{}"),
    CliError,
    "its header is cut off",
  );
  assertThrows(decoding("HOMETOOL/PLACES\n1\n{"), CliError, "not valid JSON");
  // parses as JSON, but is not a header
  assertThrows(decoding("HOMETOOL/PLACES\n2\n{}"), CliError, "malformed");
});

test("an index built from another field list is rejected", () => {
  const renamed = withEditedHeader(
    encodeIndex(buildIndex(places, ["GB"], "2026-08-30T00:00:00.000Z")),
    (header) => header.replace('"tel"', '"fax"'),
  );
  assertThrows(
    () => decodeIndex(renamed),
    CliError,
    "foursquare index carries the fields",
  );
});

test("an index header requires an ISO build timestamp", () => {
  const bytes = withEditedHeader(
    encodeIndex(buildIndex(places, ["GB"], "2026-08-30T00:00:00.000Z")),
    (header) =>
      header.replace("2026-08-30T00:00:00.000Z", "2026-99-99T99:99:99.999Z"),
  );
  assertThrows(() => decodeIndex(bytes), CliError, "header is malformed");
});

test.each([
  "a count the sections cannot honour",
  "a category outside the vocabulary",
  "cell ids out of order",
  "text offsets running backwards",
])(
  "sections that disagree with each other are rejected: %s",
  async (caseName) => {
    // Every query indexes across sections — cellStarts one past a cellIds hit,
    // categoryValues into the vocabulary, offsets one past a position — so a
    // file whose sections disagree must fail on decode, not answer garbage.
    const built = () => buildIndex(places, ["GB"], "2026-08-30T00:00:00.000Z");

    if (caseName === "a count the sections cannot honour") {
      const bytes = withEditedHeader(encodeIndex(built()), (header) =>
        header.replace('"count":3', '"count":9'),
      );
      assertThrows(() => decodeIndex(bytes), CliError, "for 9 places");
    }

    if (caseName === "a category outside the vocabulary") {
      const index = built();
      index.categoryValues[0] = 60000;
      assertThrows(
        () => decodeIndex(encodeIndex(index)),
        CliError,
        "vocabulary",
      );
    }

    if (caseName === "cell ids out of order") {
      const index = built();
      index.cellIds.reverse();
      assertThrows(
        () => decodeIndex(encodeIndex(index)),
        CliError,
        "cell ids are not sorted",
      );
    }

    if (caseName === "text offsets running backwards") {
      const index = built();
      const offsets = index.text[1].offsets;
      offsets[1] = offsets[offsets.length - 1];
      assertThrows(
        () => decodeIndex(encodeIndex(index)),
        CliError,
        "runs backwards",
      );
    }
  },
);

test("an unreadable index names the file and the fix", async () => {
  await withTempDir(async (dir) => {
    const garbage = `${dir}/garbage.idx`;
    await writeFile(garbage, "not an index at all");
    const rejected = await assertRejects(
      () => loadIndex(garbage, { defaultIndexPath: undefined }),
      CliError,
    );
    assertEquals(
      rejected.message,
      `index at ${garbage}: not a foursquare index file — rebuild it with 'foursquare build'`,
    );

    // a file cut short mid-section decodes no further than a garbage one
    const path = await writeIndex(dir, places);
    const whole = await readFile(path);
    await writeFile(path, whole.slice(0, whole.length - 8));
    const truncated = await assertRejects(
      () => loadIndex(path, { defaultIndexPath: undefined }),
      CliError,
    );
    assertStringIncludes(
      truncated.message,
      `index at ${path}: foursquare index has an unusable `,
    );
    assertStringIncludes(
      truncated.message,
      "— rebuild it with 'foursquare build'",
    );
  });
});

test("more category labels than the index can address is refused", () => {
  const everything: PlaceRecord = {
    id: "x",
    name: "Everything",
    latitude: 51.5,
    longitude: -0.1,
    // one past what a Uint16Array category id can hold
    categories: Array.from({ length: 0x10001 }, (_, i) => `Category ${i}`),
  };
  assertThrows(
    () => buildIndex([everything], ["GB"], "2026-08-30T00:00:00.000Z"),
    CliError,
    "distinct category labels",
  );
});

test("a point's type is the top of its category hierarchy", () => {
  const of = (categories: string[]) => topLevelCategory(categories);
  assertEquals(of(["Dining and Drinking > Bar > Pub"]), "Dining and Drinking");
  assertEquals(of(["Retail"]), "Retail");
  assertEquals(
    of(["arts and entertainment > Museum"]),
    "Arts And Entertainment",
  );
  assertEquals(of(["RETAIL > Supermarket"]), "Retail");
  // the first category is Foursquare's primary one
  assertEquals(of(["Retail > Supermarket", "Dining and Drinking"]), "Retail");
  // no category means no type, which the viewer draws in its default colour
  assertEquals(of([]), undefined);
});

test("a category filter matches whole path segments, not substrings", () => {
  const bar = "Dining and Drinking > Bar > Pub";
  // as much of the path as you name decides how coarse the filter is
  assertEquals(matchesCategory(bar, "Dining and Drinking"), true);
  assertEquals(matchesCategory(bar, "Dining and Drinking > Bar"), true);
  assertEquals(matchesCategory(bar, "Bar"), true);
  assertEquals(matchesCategory(bar, "pub"), true);
  // the cases that substring matching got wrong on the real vocabulary
  assertEquals(
    matchesCategory("Business and Professional Services > Barbershop", "Bar"),
    false,
  );
  assertEquals(
    matchesCategory("Travel and Transportation > Parking", "Park"),
    false,
  );
  assertEquals(
    matchesCategory("Business and Professional Services > Publisher", "Pub"),
    false,
  );
  // a path only matches in order
  assertEquals(matchesCategory(bar, "Pub > Bar"), false);
  assertEquals(matchesCategory(bar, ""), false);
});

test("the vocabulary is reported as the hierarchy it describes", () => {
  const tree = categoryTree([
    "Dining and Drinking > Bar > Pub",
    "Dining and Drinking > Cafe",
    "Retail",
  ]);
  assertEquals(Object.keys(tree).sort(), ["Dining and Drinking", "Retail"]);
  assertEquals(Object.keys(tree["Dining and Drinking"]).sort(), [
    "Bar",
    "Cafe",
  ]);
  assertEquals(Object.keys(tree["Dining and Drinking"].Bar), ["Pub"]);
  // every path through the tree is a valid --category argument
  assertEquals(
    matchesCategory(
      "Dining and Drinking > Bar > Pub",
      "Dining and Drinking > Bar",
    ),
    true,
  );
});

test("every carried field survives the round trip", () => {
  const full: PlaceRecord = {
    id: "x",
    name: "The Bell",
    latitude: 52.2,
    longitude: 0.11,
    categories: ["Dining and Drinking > Bar > Pub"],
    address: "1 High St",
    locality: "Cambridge",
    postcode: "CB2 1AA",
    country: "GB",
    website: "https://example.com",
    tel: "+441223000000",
    closed: "2024-01-01",
  };
  const index = roundTrip([full]);
  assertEquals(index.count, 1);
  assertEquals(index.countries, ["GB"]);
  assertEquals(readRecord(index, 0), full);
  // absent fields come back absent, not as empty strings
  const sparse = roundTrip([
    {
      id: "y",
      name: "",
      latitude: 1,
      longitude: 1,
      categories: [],
    },
  ]);
  assertEquals(readRecord(sparse, 0), {
    id: "y",
    name: "",
    latitude: 1,
    longitude: 1,
    categories: [],
  });
});

function box(
  west: number,
  south: number,
  east: number,
  north: number,
): Polygon {
  return {
    type: "Polygon",
    coordinates: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
  };
}

// The query 'foursquare within' runs, called as the command calls it.
function indexedIds(
  index: PlacesIndex,
  geometry: Polygon | MultiPolygon,
  queries: readonly string[],
): string[] {
  const { places } = placesWithin(
    index,
    [geometry],
    matchingCategoryIds(index, queries),
  );
  return places.map((place) => place.id).sort();
}

function fullScanIds(
  index: PlacesIndex,
  geometry: Polygon | MultiPolygon,
  queries: readonly string[],
): string[] {
  const polygon = preparePolygon(geometry);
  const ids: string[] = [];
  for (let i = 0; i < index.count; i++) {
    const place = readRecord(index, i);
    if (
      (queries.length === 0 ||
        place.categories.some((label) =>
          queries.some((query) => matchesCategory(label, query)),
        )) &&
      contains(polygon, place.longitude, place.latitude)
    ) {
      ids.push(place.id);
    }
  }
  return ids.sort();
}

test("cell and category filtering returns the exact full-scan id sets", () => {
  const records: PlaceRecord[] = [];
  for (let y = 0; y <= 40; y++) {
    for (let x = 0; x <= 80; x++) {
      const sequence = y * 81 + x;
      records.push({
        id: String(sequence),
        name: `Place ${sequence}`,
        latitude: 51.4 + y * 0.005,
        longitude: -0.3 + x * 0.005,
        categories:
          sequence % 3 === 0
            ? ["Dining and Drinking > Bar > Pub"]
            : sequence % 3 === 1
              ? ["Dining and Drinking > Cafe"]
              : ["Retail"],
      });
    }
  }
  const index = roundTrip(records);
  const wobble: Position[] = Array.from({ length: 48 }, (_, i) => {
    const angle = (i * 2 * Math.PI) / 48;
    const radius = 1 + 0.22 * Math.sin(7 * angle);
    return [
      -0.1 + Math.cos(angle) * 0.135 * radius,
      51.5 + Math.sin(angle) * 0.075 * radius,
    ];
  });
  wobble.push(wobble[0]);
  const shapes: (Polygon | MultiPolygon)[] = [
    box(-0.103, 51.497, -0.097, 51.503),
    box(-0.27, 51.42, 0.07, 51.58),
    { type: "Polygon", coordinates: [wobble] },
    {
      type: "Polygon",
      coordinates: [
        box(-0.25, 51.42, 0.05, 51.58).coordinates[0],
        box(-0.15, 51.47, -0.05, 51.53).coordinates[0],
      ],
    },
    {
      type: "MultiPolygon",
      coordinates: [
        box(-0.28, 51.42, -0.2, 51.48).coordinates,
        box(0, 51.52, 0.08, 51.58).coordinates,
      ],
    },
    box(-4.1, 50.1, -3.9, 50.3),
  ];
  for (const shape of shapes) {
    for (const queries of [[], ["Bar"]]) {
      assertEquals(
        indexedIds(index, shape, queries),
        fullScanIds(index, shape, queries),
      );
    }
  }
});
