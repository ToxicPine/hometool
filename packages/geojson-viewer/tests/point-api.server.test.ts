import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFeatureStore,
  type FeatureStore,
} from "../src/server/geojson.server.ts";
import {
  createPointDetailResponse,
  createPointViewportResponse,
  parseLondonViewport,
} from "../src/server/point-api.server.ts";
import type { ViewportPointProperties } from "../src/shared/types.ts";
import { TEST_COLLECTION } from "./fixtures.ts";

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
      body.features.map(
        (feature: { properties: ViewportPointProperties }) =>
          feature.properties,
      ),
    ).toEqual([
      { id: "near-a", cluster: false, type: "property", color: "#cc28ac" },
      { id: "near-b", cluster: false, type: "station", color: "#1cb0ba" },
    ]);
  });

  it("hides the types the legend has switched off, before clustering", async () => {
    const shown = async (query: string) => {
      const body = await createPointViewportResponse(
        store,
        `http://localhost/api/points?west=-0.2&south=51.4&east=0.3&north=51.7&zoom=20${query}`,
      ).json();
      return body.features.map((feature: { id: string }) => feature.id);
    };

    expect(await shown("")).toEqual(["near-a", "near-b", "far"]);
    expect(await shown("&hide=station")).toEqual(["near-a", "far"]);
    // an empty value is the bucket the legend calls Untyped, not a no-op
    expect(await shown("&hide=")).toEqual(["near-a", "near-b"]);
    expect(await shown("&hide=station&hide=")).toEqual(["near-a"]);
    // a type this file has never heard of simply hides nothing
    expect(await shown("&hide=school")).toEqual(["near-a", "near-b", "far"]);
  });

  it("draws a cluster in its members' colour only while they agree", async () => {
    const clusterColor = async (query: string) => {
      const body = await createPointViewportResponse(
        store,
        `http://localhost/api/points?west=-0.2&south=51.4&east=0&north=51.6&zoom=8${query}`,
      ).json();
      return body.features.find(
        (feature: { properties: { cluster: boolean } }) =>
          feature.properties.cluster,
      )?.properties.color;
    };

    // near-a is a property and near-b a station, so the pair reads as neither
    expect(await clusterColor("")).toBe("#262626");
    expect(await clusterColor("&hide=station")).toBeUndefined();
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
      parseLondonViewport(
        "http://localhost/api/points?west=-1&south=51&east=1&north=52&zoom=9.8",
      ),
    ).toMatchObject({ ok: true, zoom: 9 });
    expect(
      createPointViewportResponse(
        store,
        "http://localhost/api/points?west=1&south=51&east=-1&north=52&zoom=9",
      ).status,
    ).toBe(400);
  });

  it("rejects blank coordinates instead of coercing them to zero", async () => {
    // Number("") === 0: an empty west must not silently become the meridian.
    for (const query of [
      "west=&south=51&east=1&north=52&zoom=9",
      "west=-1&south=51&east=1&north=52&zoom=",
      "west=%20&south=51&east=1&north=52&zoom=9",
      "south=51&east=1&north=52&zoom=9",
    ]) {
      const response = createPointViewportResponse(
        store,
        `http://localhost/api/points?${query}`,
      );
      expect(response.status).toBe(400);
      expect((await response.json()).error).toContain("expected a number");
    }
  });
});

describe("store failures reaching the client", () => {
  const configuredPath = process.env["HOMETOOL_GEOJSON_PATH"];

  afterEach(() => {
    if (configuredPath === undefined)
      delete process.env["HOMETOOL_GEOJSON_PATH"];
    else process.env["HOMETOOL_GEOJSON_PATH"] = configuredPath;
  });

  async function respondToLoadFailure(): Promise<{
    status: number;
    error: unknown;
  }> {
    vi.resetModules();
    const { withFeatureStore } =
      await import("../src/server/point-api.server.ts");
    const response = await withFeatureStore(() => {
      throw new Error("the handler must not run without a store");
    });
    return { status: response.status, error: (await response.json()).error };
  }

  it("says the app was started without an input file", async () => {
    delete process.env["HOMETOOL_GEOJSON_PATH"];

    expect(await respondToLoadFailure()).toMatchObject({
      status: 500,
      error: expect.stringContaining("not configured"),
    });
  });

  it("names the file it could not read", async () => {
    const path = join(
      await mkdtemp(`${tmpdir()}/${"point-api-"}`),
      "absent.geojson",
    );
    process.env["HOMETOOL_GEOJSON_PATH"] = path;

    expect(await respondToLoadFailure()).toMatchObject({
      status: 500,
      error: expect.stringContaining(`could not read ${path}`),
    });
  });
});
