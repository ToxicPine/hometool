import { beforeEach, describe, expect, it } from "vitest";
import { TEST_COLLECTION } from "../test-fixtures.ts";
import { createFeatureStore, type FeatureStore } from "./geojson.server.ts";
import {
  createPointDetailResponse,
  createPointViewportResponse,
  parseViewport,
} from "./point-api.server.ts";

describe("point API", () => {
  let store: FeatureStore;

  beforeEach(() => {
    store = createFeatureStore(TEST_COLLECTION, "fixture.geojson");
  });

  it("filters individual points to the requested viewport", async () => {
    const response = createPointViewportResponse(
      store,
      "http://localhost/api/points?west=-0.101&south=51.499&east=-0.099&north=51.501&zoom=20",
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(
      body.features.map((feature: { properties: { id: string } }) =>
        feature.properties.id
      ),
    )
      .toEqual(["near-a", "near-b"]);
  });

  it("returns clusters at low zoom without point metadata", async () => {
    const response = createPointViewportResponse(
      store,
      "http://localhost/api/points?west=-0.2&south=51.4&east=0&north=51.6&zoom=8",
    );
    const body = await response.json();
    const cluster = body.features.find(
      (feature: { properties: { cluster: boolean } }) =>
        feature.properties.cluster,
    );

    expect(cluster.properties).toMatchObject({ cluster: true, pointCount: 2 });
    expect(cluster.properties).not.toHaveProperty("address");
    expect(cluster.properties.expansionZoom).toBeGreaterThan(8);
  });

  it("returns full metadata only from the detail response", async () => {
    const found = createPointDetailResponse(store, "near-a");
    const missing = createPointDetailResponse(store, "unknown");

    await expect(found.json()).resolves.toMatchObject({
      id: "near-a",
      properties: { address: "1 Test Street" },
    });
    expect(missing.status).toBe(404);
    await expect(missing.json()).resolves.toEqual({
      error: 'unknown point id "unknown"',
    });
  });

  it("clamps valid viewports to London and reports invalid bounds", () => {
    expect(
      parseViewport(
        "http://localhost/api/points?west=-1&south=51&east=1&north=52&zoom=9.8",
      ),
    ).toMatchObject({ zoom: 9 });
    expect(
      createPointViewportResponse(
        store,
        "http://localhost/api/points?west=1&south=51&east=-1&north=52&zoom=9",
      ).status,
    ).toBe(400);
  });
});
