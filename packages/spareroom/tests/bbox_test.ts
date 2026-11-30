import { test } from "bun:test";
import { assertEquals, assertThrows } from "../../../tests/assert.ts";
import {
  boundingBoxParams,
  boundingBoxQueries,
  boundingBoxQuery,
  expandBoundingBoxToAspect,
} from "../lib/bbox.ts";
import { SpareroomError } from "../lib/http.ts";

// The deltas are the box's full spans: SpareRoom serves centre ± delta/2.
test("boundingBoxQuery centres the box and keeps the full spans", () => {
  const box = boundingBoxQuery({
    type: "Polygon",
    coordinates: [
      [
        [-0.08, 51.52],
        [-0.02, 51.52],
        [-0.02, 51.56],
        [-0.08, 51.56],
        [-0.08, 51.52],
      ],
    ],
  });
  assertEquals(box.latitude.toFixed(3), "51.540");
  assertEquals(box.longitude.toFixed(3), "-0.050");
  assertEquals(box.latitudeDelta.toFixed(3), "0.040");
  assertEquals(box.longitudeDelta.toFixed(3), "0.060");
});

test("a MultiPolygon's box covers every part", () => {
  const box = boundingBoxQuery({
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
          [3, 3],
          [4, 3],
          [4, 4],
          [3, 4],
          [3, 3],
        ],
      ],
    ],
  });
  assertEquals(box.latitude, 2);
  assertEquals(box.longitude, 2);
  assertEquals(box.latitudeDelta, 4);
  assertEquals(box.longitudeDelta, 4);
});

test("disjoint polygons get separate tight boxes", () => {
  const boxes = boundingBoxQueries(
    {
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
    { maxBoxes: 8, targetCoverage: 0.8 },
  );
  assertEquals(boxes, [
    {
      latitude: 0.5,
      longitude: 0.5,
      latitudeDelta: 1,
      longitudeDelta: 1,
    },
    {
      latitude: 9.5,
      longitude: 9.5,
      latitudeDelta: 1,
      longitudeDelta: 1,
    },
  ]);
});

test("an irregular polygon is tightened within the box budget", () => {
  const geometry = {
    type: "Polygon" as const,
    coordinates: [
      [
        [0, 0],
        [10, 0],
        [0, 10],
        [0, 0],
      ],
    ],
  };
  const original = boundingBoxQuery(geometry);
  const boxes = boundingBoxQueries(geometry, {
    maxBoxes: 4,
    targetCoverage: 0.8,
  });
  const searchedArea = boxes.reduce(
    (sum, box) => sum + box.latitudeDelta * box.longitudeDelta,
    0,
  );
  assertEquals(boxes.length, 4);
  assertEquals(searchedArea, 62.5);
  assertEquals(original.latitudeDelta * original.longitudeDelta, 100);
});

test("one box is both a valid budget and the coarse-grained mode", () => {
  const geometry = {
    type: "Polygon" as const,
    coordinates: [
      [
        [0, 0],
        [10, 0],
        [0, 10],
        [0, 0],
      ],
    ],
  };
  assertEquals(
    boundingBoxQueries(geometry, { maxBoxes: 1, targetCoverage: 1 }),
    [boundingBoxQuery(geometry)],
  );
});

test("an empty geometry is refused", () => {
  assertThrows(
    () => boundingBoxQuery({ type: "Polygon", coordinates: [] }),
    SpareroomError,
    "no coordinates",
  );
});

test("boundingBoxParams spells the API's parameter names", () => {
  assertEquals(
    boundingBoxParams({
      latitude: 51.54,
      longitude: -0.05,
      latitudeDelta: 0.02,
      longitudeDelta: 0.03,
    }),
    {
      latitude: "51.54",
      longitude: "-0.05",
      latitude_delta: "0.02",
      longitude_delta: "0.03",
    },
  );
});

test("expandBoundingBoxToAspect only widens the short dimension", () => {
  assertEquals(
    expandBoundingBoxToAspect(
      {
        latitude: 51.54,
        longitude: -0.05,
        latitudeDelta: 0.04,
        longitudeDelta: 0.02,
      },
      1.5,
    ),
    {
      latitude: 51.54,
      longitude: -0.05,
      latitudeDelta: 0.04,
      longitudeDelta: 0.06,
    },
  );
});
