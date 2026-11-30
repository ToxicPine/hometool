import { test } from "bun:test";
import { assert, assertEquals } from "../../../tests/assert.ts";
import type { Polygon } from "geojson";
import { prepareSearchGeometry } from "../lib/search_geometry.ts";
import {
  perimeterToPolylines,
  polylinesToPerimeter,
} from "../lib/perimeter.ts";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";

// Component 51 of the real new-listing-check isochrone: it becomes a line
// after precision-5 encoding, and Rightmove rejects the resulting search.
const tiny: Polygon = {
  type: "Polygon",
  coordinates: [
    [
      [-0.010052460827864707, 51.456131846553774],
      [-0.010047347750514746, 51.45613504847279],
      [-0.010052460827864707, 51.45613825039181],
      [-0.010052460827864707, 51.456131846553774],
    ],
  ],
};

test("collapsed polygons get a non-degenerate rectangle containing every original vertex", () => {
  const point: Polygon = {
    type: "Polygon",
    coordinates: [
      [
        [0.000001, 0.000001],
        [0.000002, 0.000001],
        [0.000002, 0.000002],
        [0.000001, 0.000001],
      ],
    ],
  };
  // Three distinct encoded vertices, but all collinear.
  const line: Polygon = {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [0.00001, 0.000001],
        [0.00002, 0],
        [0, 0],
      ],
    ],
  };
  for (const polygon of [tiny, point, line]) {
    const search = prepareSearchGeometry(polygon);
    assertEquals(search.expandedPolygonCount, 1);
    assertEquals(search.requiresFiltering, true);
    const geometry = polylinesToPerimeter(search.polylines);
    assertEquals(prepareSearchGeometry(geometry).expandedPolygonCount, 0);
    for (const vertex of polygon.coordinates[0]) {
      assert(booleanPointInPolygon(vertex, geometry));
    }
  }
});

test("multipolygons retain tiny components and leave ordinary rings unchanged", () => {
  const normal = [
    [0, 0],
    [1, 0],
    [0, 1],
    [0, 0],
  ];
  const polygon: Polygon = { type: "Polygon", coordinates: [normal] };
  const search = prepareSearchGeometry({
    type: "MultiPolygon",
    coordinates: [polygon.coordinates, tiny.coordinates],
  });
  assertEquals(search.expandedPolygonCount, 1);
  assertEquals(search.requiresFiltering, true);
  assertEquals(search.polylines.length, 2);
  assertEquals(search.polylines[0], perimeterToPolylines(polygon)[0]);
});

test("ordinary polygons need filtering only when they have holes", () => {
  const outer = [
    [0, 0],
    [1, 0],
    [0, 1],
    [0, 0],
  ];
  const hole = [
    [0.1, 0.1],
    [0.2, 0.1],
    [0.1, 0.2],
    [0.1, 0.1],
  ];
  for (const ring of [outer, outer.toReversed()]) {
    const polygon: Polygon = { type: "Polygon", coordinates: [ring] };
    const search = prepareSearchGeometry(polygon);
    assertEquals(search.requiresFiltering, false);
    assertEquals(search.expandedPolygonCount, 0);
    assertEquals(search.polylines, perimeterToPolylines(polygon));
    const withHole = prepareSearchGeometry({
      type: "Polygon",
      coordinates: [ring, hole],
    });
    assertEquals(withHole.requiresFiltering, true);
    assertEquals(withHole.expandedPolygonCount, 0);
    assertEquals(withHole.polylines, search.polylines);
  }
});

test("small polygons with nonzero encoded area are not expanded", () => {
  const polygon: Polygon = {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [0.00001, 0],
        [0, 0.00001],
        [0, 0],
      ],
    ],
  };
  const search = prepareSearchGeometry(polygon);
  assertEquals(search.expandedPolygonCount, 0);
  assertEquals(search.requiresFiltering, false);
  assertEquals(search.polylines, perimeterToPolylines(polygon));
});
