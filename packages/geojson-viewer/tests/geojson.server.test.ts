import { writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createFeatureStore,
  getPointFeaturesInViewport,
  parseFeatureCollection,
  pointIndexKey,
  readFeatureCollectionFile,
} from "../src/server/geojson.server.ts";
import { LONDON_BOUNDS } from "../src/shared/london.ts";
import { TEST_COLLECTION } from "./fixtures.ts";

const pointFeature = (id: string, coordinates: [number, number]) => ({
  type: "Feature" as const,
  id,
  properties: null,
  geometry: { type: "Point" as const, coordinates },
});

describe("GeoJSON file validation", () => {
  it("accepts a valid FeatureCollection and indexes its stable IDs", () => {
    const collection = parseFeatureCollection(
      TEST_COLLECTION,
      "fixture.geojson",
    );
    const store = createFeatureStore(collection, "fixture.geojson");

    expect(store.pointDetails.get("near-a")?.properties).toEqual({
      address: "1 Test Street",
      type: "property",
    });
    expect(store.bootstrap.polygons[0]).toMatchObject({
      id: "camden",
      label: "Camden test area",
    });
  });

  it("summarises the kinds of point present, untyped ones last", () => {
    const store = createFeatureStore(TEST_COLLECTION, "fixture.geojson");

    expect(store.bootstrap.pointTypes).toEqual([
      { label: "property", color: "#cc28ac", count: 1 },
      { label: "station", color: "#1cb0ba", count: 1 },
      { label: "", color: "#262626", count: 1 },
    ]);
  });

  it("counts every coordinate of a MultiPoint under its feature's type", () => {
    const store = createFeatureStore({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: "pair",
          properties: { type: "station" },
          geometry: {
            type: "MultiPoint",
            coordinates: [
              [-0.1, 51.5],
              [-0.11, 51.51],
            ],
          },
        },
      ],
    });

    expect(store.bootstrap.pointTypes).toEqual([
      { label: "station", color: "#1cb0ba", count: 2 },
    ]);
  });

  it("refuses a feature id that a MultiPoint coordinate already answers to", () => {
    const collision = {
      type: "FeatureCollection" as const,
      features: [
        {
          type: "Feature" as const,
          id: "pair",
          properties: null,
          geometry: {
            type: "MultiPoint" as const,
            coordinates: [
              [-0.1, 51.5],
              [-0.11, 51.51],
            ],
          },
        },
        pointFeature("pair:point:2", [-0.12, 51.52]),
      ],
    };

    expect(() => createFeatureStore(collision, "collision.geojson")).toThrow(
      'two features claim the point id "pair:point:2"',
    );
  });

  it("indexes points outside London and skips unsupported geometry", () => {
    const store = createFeatureStore({
      type: "FeatureCollection",
      features: [
        pointFeature("in-london", [-0.1, 51.5]),
        pointFeature("in-birmingham", [-1.8904, 52.4862]),
        {
          type: "Feature",
          id: "a-route",
          properties: null,
          geometry: {
            type: "LineString",
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
        },
      ],
    });

    expect(store.pointDetails.has("in-london")).toBe(true);
    expect(store.pointDetails.has("in-birmingham")).toBe(true);
    expect(store.pointDetails.has("a-route")).toBe(false);
    expect(store.pointFeatures).toHaveLength(2);
  });

  it("falls back to the unique feature ID when a polygon has no semantic name", () => {
    const polygon = {
      ...TEST_COLLECTION.features[0],
      id: "unnamed-region",
      properties: { category: "test" },
    };
    const store = createFeatureStore({
      type: "FeatureCollection",
      features: [polygon],
    });

    expect(store.bootstrap.polygons[0]?.label).toBe("unnamed-region");
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["blank", "   "],
    ["malformed", { bad: true }],
  ])("rejects a %s feature ID", (_case, id) => {
    const feature = { ...TEST_COLLECTION.features[1], id };
    const document = { type: "FeatureCollection", features: [feature] };
    expect(() => parseFeatureCollection(document, "bad.geojson")).toThrow(
      "expected a non-empty string or finite number",
    );
  });

  it("reports every issue, not just the first", () => {
    const document = {
      type: "FeatureCollection",
      features: [
        { ...TEST_COLLECTION.features[1], id: "" },
        { ...TEST_COLLECTION.features[2], id: "" },
      ],
    };

    try {
      parseFeatureCollection(document, "bad.geojson");
      expect.unreachable("expected the collection to be rejected");
    } catch (error) {
      const { message } = error as Error;
      expect(message).toContain("invalid GeoJSON in bad.geojson");
      expect(message).toContain("features[0].id");
      expect(message).toContain("features[1].id");
    }
  });

  it("rejects duplicate feature IDs before indexing", () => {
    const duplicate = {
      type: "FeatureCollection",
      features: [
        TEST_COLLECTION.features[1],
        { ...TEST_COLLECTION.features[2], id: "near-a" },
      ],
    };
    expect(() =>
      parseFeatureCollection(duplicate, "duplicate.geojson"),
    ).toThrow('duplicate feature id "near-a"');
  });

  it("reports malformed JSON with the input path", async () => {
    const directory = await mkdtemp(`${tmpdir()}/${"geojson-viewer-test-"}`);
    const path = join(directory, "broken.geojson");
    await writeFile(path, "{broken");

    await expect(readFeatureCollectionFile(path)).rejects.toThrow(
      `invalid GeoJSON in ${path}`,
    );
  });
});

describe("point index cache", () => {
  it("keys an index by the set of types it hides, however they are spelled", () => {
    expect(pointIndexKey([])).toBe(pointIndexKey(new Set()));
    expect(pointIndexKey(["b", "a", "a"])).toBe(pointIndexKey(["a", "b"]));
    // The untyped bucket is the empty label, and hiding it is not hiding
    // nothing.
    expect(pointIndexKey([""])).not.toBe(pointIndexKey([]));
  });

  it("does not build an index for types the file has never heard of", () => {
    const store = createFeatureStore(TEST_COLLECTION, "fixture.geojson");
    const cachedIndexes = () => store.pointIndexes.size;

    expect(cachedIndexes()).toBe(1);
    for (const nonsense of ["school", "hospital", "café"]) {
      getPointFeaturesInViewport(store, LONDON_BOUNDS, 20, [nonsense]);
    }
    expect(cachedIndexes()).toBe(1);

    getPointFeaturesInViewport(store, LONDON_BOUNDS, 20, ["station"]);
    expect(cachedIndexes()).toBe(2);
    // ...and the same request again is served from the cache.
    getPointFeaturesInViewport(store, LONDON_BOUNDS, 20, ["station", "school"]);
    expect(cachedIndexes()).toBe(2);
  });
});
