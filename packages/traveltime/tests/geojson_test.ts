import { test } from "bun:test";
import {
  assertEquals,
  assertNotEquals,
  assertThrows,
} from "../../../tests/assert.ts";
import { withFeatureIds } from "../lib/geojson.ts";

const polygon = {
  type: "Polygon" as const,
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ],
};

test("features receive unique ids without losing API data", () => {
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

test("assigned ids are deterministic across runs", () => {
  const payload = {
    type: "FeatureCollection",
    features: [
      { type: "Feature", properties: {}, geometry: polygon },
      { type: "Feature", id: "dup", properties: {}, geometry: polygon },
      { type: "Feature", id: "dup", properties: {}, geometry: polygon },
    ],
  };
  const ids = () => withFeatureIds(payload).features.map(({ id }) => id);
  assertEquals(ids(), ["feature-0", "dup", "feature-2"]);
  assertEquals(ids(), ids());
});

test("a search namespace keeps independently generated maps composable", () => {
  const first = withFeatureIds(
    {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: polygon,
        },
      ],
    },
    "time-map:departure:51.508,-0.1281:walking:600:now",
  );
  const second = withFeatureIds(
    {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: polygon,
        },
      ],
    },
    "time-map:departure:51.5117,-0.124:walking:600:now",
  );

  assertNotEquals(first.features[0].id, second.features[0].id);
});

test("a positional id already taken probes to the next free one", () => {
  const result = withFeatureIds({
    type: "FeatureCollection",
    features: [
      { type: "Feature", id: "feature-1", properties: {}, geometry: polygon },
      { type: "Feature", id: "feature-1", properties: {}, geometry: polygon },
    ],
  });
  assertEquals(
    result.features.map(({ id }) => id),
    ["feature-1", "feature-1-2"],
  );
});

test("invalid GeoJSON is rejected before transformation", () => {
  assertThrows(
    () => withFeatureIds({ type: "FeatureCollection", features: "nope" }),
    Error,
    "invalid GeoJSON in TravelTime API response",
  );
});
