import type { KeyedFeatureCollection } from "../src/server/geojson.server.ts";

export const TEST_COLLECTION: KeyedFeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      id: "camden",
      properties: { name: "Camden test area", borough: "Camden" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-0.16, 51.53],
            [-0.12, 51.53],
            [-0.12, 51.56],
            [-0.16, 51.56],
            [-0.16, 51.53],
          ],
        ],
      },
    },
    {
      type: "Feature",
      id: "near-a",
      properties: { address: "1 Test Street", type: "property" },
      geometry: { type: "Point", coordinates: [-0.1, 51.5] },
    },
    {
      type: "Feature",
      id: "near-b",
      properties: { address: "2 Test Street", type: "station" },
      geometry: { type: "Point", coordinates: [-0.1002, 51.5002] },
    },
    {
      type: "Feature",
      id: "far",
      properties: { address: "3 Distant Street" },
      geometry: { type: "Point", coordinates: [0.2, 51.6] },
    },
  ],
};
