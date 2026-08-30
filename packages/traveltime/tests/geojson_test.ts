import { assertEquals, assertNotEquals, assertThrows } from "@std/assert";
import { withFeatureIds } from "../lib/geojson.ts";

const polygon = {
  type: "Polygon" as const,
  coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]],
};

Deno.test("features receive unique ids without losing API data", () => {
  const result = withFeatureIds({
    type: "FeatureCollection",
    source: "TravelTime",
    features: [
      {
        type: "Feature",
        id: "given",
        properties: { searchId: "one" },
        geometry: polygon,
      },
      {
        type: "Feature",
        id: "given",
        properties: { searchId: "two" },
        geometry: polygon,
      },
      {
        type: "Feature",
        properties: { searchId: "three" },
        geometry: polygon,
      },
    ],
  });

  assertEquals(result.source, "TravelTime");
  assertEquals(result.features[0].id, "given");
  assertNotEquals(result.features[1].id, "given");
  assertEquals(new Set(result.features.map(({ id }) => String(id))).size, 3);
  assertEquals(result.features[2].properties, { searchId: "three" });
});

Deno.test("invalid GeoJSON is rejected before transformation", () => {
  assertThrows(
    () => withFeatureIds({ type: "FeatureCollection", features: "nope" }),
    Error,
    "invalid GeoJSON in TravelTime API response",
  );
});
