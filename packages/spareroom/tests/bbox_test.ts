import { assertEquals, assertThrows } from "@std/assert";
import { boundingBoxParams, boundingBoxQuery } from "../lib/bbox.ts";
import { SpareroomError } from "../lib/http.ts";

// The deltas are the box's full spans: SpareRoom serves centre ± delta/2.
Deno.test("boundingBoxQuery centres the box and keeps the full spans", () => {
  const box = boundingBoxQuery({
    type: "Polygon",
    coordinates: [[[-0.08, 51.52], [-0.02, 51.52], [-0.02, 51.56], [
      -0.08,
      51.56,
    ], [-0.08, 51.52]]],
  });
  assertEquals(box.latitude.toFixed(3), "51.540");
  assertEquals(box.longitude.toFixed(3), "-0.050");
  assertEquals(box.latitudeDelta.toFixed(3), "0.040");
  assertEquals(box.longitudeDelta.toFixed(3), "0.060");
});

Deno.test("a MultiPolygon's box covers every part", () => {
  const box = boundingBoxQuery({
    type: "MultiPolygon",
    coordinates: [
      [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
      [[[3, 3], [4, 3], [4, 4], [3, 4], [3, 3]]],
    ],
  });
  assertEquals(box.latitude, 2);
  assertEquals(box.longitude, 2);
  assertEquals(box.latitudeDelta, 4);
  assertEquals(box.longitudeDelta, 4);
});

Deno.test("an empty geometry is refused", () => {
  assertThrows(
    () => boundingBoxQuery({ type: "Polygon", coordinates: [] }),
    SpareroomError,
    "no coordinates",
  );
});

Deno.test("boundingBoxParams spells the API's parameter names", () => {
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
