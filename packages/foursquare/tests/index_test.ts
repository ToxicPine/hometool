import { assertEquals, assertThrows } from "@std/assert";
import type { MultiPolygon, Polygon, Position } from "geojson";
import { cellRanges, latRow, lonColumn } from "../lib/grid.ts";
import {
  buildIndex,
  decodeIndex,
  encodeIndex,
  hasAnyCategory,
  type PlaceRecord,
  type PlacesIndex,
  pointsInBox,
  readRecord,
} from "../lib/index_format.ts";
import {
  categoryTree,
  matchesCategory,
  topLevelCategory,
} from "../lib/category.ts";
import { contains, preparePolygon } from "../lib/polygon.ts";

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

Deno.test("a place survives the round trip through the packed file", () => {
  const index = roundTrip(places);
  assertEquals(index.count, 3);
  assertEquals(index.countries, ["GB"]);
  const all = Array.from(
    { length: index.count },
    (_, i) => readRecord(index, i),
  );
  const cafe = all.find((place) => place.id === "a");
  assertEquals(cafe?.name, "Cafe");
  assertEquals(cafe?.categories, ["Dining and Drinking > Cafe"]);
  // fixed-point coordinates keep 1e-7 degrees, far finer than the source data
  assertEquals(cafe?.latitude, 51.5);
  assertEquals(cafe?.longitude, -0.1);
});

Deno.test("a bounding box reads only the cells it covers", () => {
  const index = roundTrip(places);
  const spans = pointsInBox(index, {
    minLatitude: 51.49,
    minLongitude: -0.12,
    maxLatitude: 51.52,
    maxLongitude: -0.09,
  });
  const found = spans
    .flatMap(({ start, end }) =>
      Array.from(
        { length: end - start },
        (_, i) => readRecord(index, start + i),
      )
    )
    .map((place) => place.id)
    .sort();
  assertEquals(found, ["a", "b"]);
});

Deno.test("cell ranges are contiguous per latitude row", () => {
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

Deno.test("a hole in the polygon is outside it", () => {
  const prepared = preparePolygon({
    type: "Polygon",
    coordinates: [
      [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
      [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]],
    ],
  });
  assertEquals(contains(prepared, 1, 1), true);
  assertEquals(contains(prepared, 5, 5), false);
  assertEquals(contains(prepared, 20, 20), false);
});

Deno.test("a disjoint MultiPolygon keeps both lobes", () => {
  const prepared = preparePolygon({
    type: "MultiPolygon",
    coordinates: [
      [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
      [[[10, 10], [11, 10], [11, 11], [10, 11], [10, 10]]],
    ],
  });
  assertEquals(contains(prepared, 0.5, 0.5), true);
  assertEquals(contains(prepared, 10.5, 10.5), true);
  assertEquals(contains(prepared, 5, 5), false);
});

Deno.test("a corrupt index is rejected rather than misread", () => {
  assertThrows(
    () => decodeIndex(new TextEncoder().encode("not an index at all")),
    Error,
    "not a foursquare index file",
  );
});

Deno.test("a point's type is the top of its category hierarchy", () => {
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

Deno.test("a category filter matches whole path segments, not substrings", () => {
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

Deno.test("the vocabulary is reported as the hierarchy it describes", () => {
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

Deno.test("every carried field survives the round trip", () => {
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
  assertEquals(readRecord(index, 0), full);
  // absent fields come back absent, not as empty strings
  const sparse = roundTrip([{
    id: "y",
    name: "",
    latitude: 1,
    longitude: 1,
    categories: [],
  }]);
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
    coordinates: [[
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ]],
  };
}

function categoryIds(
  index: PlacesIndex,
  queries: readonly string[],
): Set<number> | undefined {
  if (queries.length === 0) {
    return undefined;
  }
  return new Set(
    index.categories.flatMap((label, id) =>
      queries.some((query) => matchesCategory(label, query)) ? [id] : []
    ),
  );
}

function indexedIds(
  index: PlacesIndex,
  geometry: Polygon | MultiPolygon,
  queries: readonly string[],
): string[] {
  const polygon = preparePolygon(geometry);
  const wanted = categoryIds(index, queries);
  const ids: string[] = [];
  for (const span of pointsInBox(index, polygon.box)) {
    for (let i = span.start; i < span.end; i++) {
      if (wanted !== undefined && !hasAnyCategory(index, i, wanted)) {
        continue;
      }
      if (
        contains(
          polygon,
          index.longitudes[i] / 1e7,
          index.latitudes[i] / 1e7,
        )
      ) {
        ids.push(readRecord(index, i).id);
      }
    }
  }
  return ids.sort();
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
          queries.some((query) => matchesCategory(label, query))
        )) &&
      contains(polygon, place.longitude, place.latitude)
    ) {
      ids.push(place.id);
    }
  }
  return ids.sort();
}

Deno.test("cell and category filtering returns the exact full-scan id sets", () => {
  const records: PlaceRecord[] = [];
  for (let y = 0; y <= 40; y++) {
    for (let x = 0; x <= 80; x++) {
      const sequence = y * 81 + x;
      records.push({
        id: String(sequence),
        name: `Place ${sequence}`,
        latitude: 51.4 + y * 0.005,
        longitude: -0.3 + x * 0.005,
        categories: sequence % 3 === 0
          ? ["Dining and Drinking > Bar > Pub"]
          : sequence % 3 === 1
          ? ["Dining and Drinking > Cafe"]
          : ["Retail"],
      });
    }
  }
  const index = roundTrip(records);
  const wobble: Position[] = Array.from({ length: 48 }, (_, i) => {
    const angle = i * 2 * Math.PI / 48;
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
