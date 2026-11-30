import { test } from "bun:test";
import { assertEquals } from "../../../tests/assert.ts";
import type { Polygon } from "geojson";
import {
  perimeterHasHoles,
  perimeterToPolylines,
  polylinesToPerimeter,
  savedAreaIdentifier,
  userDefinedAreaIdentifier,
} from "../lib/perimeter.ts";

const ring = [
  [0.09, 52.22],
  [0.15, 52.22],
  [0.12, 52.18],
  [0.09, 52.22],
];

const polygon: Polygon = { type: "Polygon", coordinates: [ring] };

test("perimeterToPolylines encodes one polyline per polygon", () => {
  assertEquals(perimeterToPolylines(polygon), ["_fv}HoqP?_vJ~xFnzD_yFnzD"]);
  const multi = perimeterToPolylines({
    type: "MultiPolygon",
    coordinates: [[ring], [ring]],
  });
  assertEquals(multi.length, 2);
});

test("perimeterToPolylines fills holes with the outer ring", () => {
  const withHole: Polygon = {
    type: "Polygon",
    coordinates: [ring, ring],
  };
  assertEquals(perimeterHasHoles(withHole), true);
  assertEquals(perimeterHasHoles(polygon), false);
  assertEquals(perimeterToPolylines(withHole), perimeterToPolylines(polygon));
});

test("polylinesToPerimeter round-trips and closes rings", () => {
  const perimeter = polylinesToPerimeter(["_fv}HoqP?_vJ~xFnzD_yFnzD"]);
  assertEquals(perimeter, polygon);
  const open = polylinesToPerimeter(["_fv}HoqP?_vJ~xFnzD"]);
  const [outerRing] =
    open.type === "Polygon" ? open.coordinates : open.coordinates[0];
  assertEquals(outerRing[0], outerRing[outerRing.length - 1]);
});

test("area identifiers match the recorded wire formats", () => {
  assertEquals(
    userDefinedAreaIdentifier("abc"),
    'USERDEFINEDAREA^{"polylines":"abc"}',
  );
  assertEquals(
    savedAreaIdentifier(10828774),
    'USERDEFINEDAREA^{"id":10828774}',
  );
});
