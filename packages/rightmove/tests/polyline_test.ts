import { test } from "bun:test";
import { assertEquals } from "../../../tests/assert.ts";
import {
  decodePolyline,
  encodePolyline,
  type LatLng,
} from "../lib/polyline.ts";

test("encodePolyline matches the value Rightmove accepts", () => {
  // Recorded from discovery: this triangle around Cambridge returned results
  // when sent as USERDEFINEDAREA polylines.
  const triangle: LatLng[] = [
    [52.22, 0.09],
    [52.22, 0.15],
    [52.18, 0.12],
    [52.22, 0.09],
  ];
  assertEquals(encodePolyline(triangle), "_fv}HoqP?_vJ~xFnzD_yFnzD");
});

test("decodePolyline inverts encodePolyline", () => {
  // Precision-5 values: the format rounds coordinates to 1e-5 degrees.
  const points: LatLng[] = [
    [52.19504, 0.11111],
    [51.50136, -0.14189],
    [55.95325, -3.18827],
  ];
  assertEquals(decodePolyline(encodePolyline(points)), points);
});

test("decodePolyline reads Rightmove region geometry", () => {
  const points = decodePolyline("_fv}HoqP?_vJ~xFnzD_yFnzD");
  assertEquals(points.length, 4);
  assertEquals(points[0], [52.22, 0.09]);
  assertEquals(points[3], points[0]);
});
