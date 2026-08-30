import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TEST_COLLECTION } from "../test-fixtures.ts";
import {
  createFeatureStore,
  parseFeatureCollection,
  readFeatureCollectionFile,
} from "./geojson.server.ts";

describe("GeoJSON file validation", () => {
  it("accepts a valid FeatureCollection and indexes its stable IDs", () => {
    const collection = parseFeatureCollection(
      TEST_COLLECTION,
      "fixture.geojson",
    );
    const store = createFeatureStore(collection, "fixture.geojson");

    expect(store.bootstrap.summary).toMatchObject({
      featureCount: 4,
      polygonCount: 1,
      pointCount: 3,
    });
    expect(store.pointDetails.get("near-a")?.properties).toEqual({
      address: "1 Test Street",
    });
    expect(store.bootstrap.polygons[0]).toMatchObject({
      id: "camden",
      label: "Camden test area",
    });
    expect(store.bootstrap.polygons[0]?.color).toMatch(
      /^oklch\(58% 0\.16 \d{1,3}(?:\.\d)?\)$/,
    );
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
    ["missing", undefined, "expected a non-empty string or finite number"],
    ["empty", "", "expected a non-empty string or finite number"],
    [
      "malformed",
      { bad: true },
      "expected a non-empty string or finite number",
    ],
  ])("rejects a %s feature ID", (_case, id, message) => {
    const feature = { ...TEST_COLLECTION.features[1], id };
    const document = { type: "FeatureCollection", features: [feature] };
    expect(() => parseFeatureCollection(document, "bad.geojson")).toThrow(
      message,
    );
  });

  it("rejects duplicate feature IDs before indexing", () => {
    const duplicate = {
      type: "FeatureCollection",
      features: [
        TEST_COLLECTION.features[1],
        { ...TEST_COLLECTION.features[2], id: "near-a" },
      ],
    };
    expect(() => parseFeatureCollection(duplicate, "duplicate.geojson"))
      .toThrow(
        'features.1.id: duplicate feature id "near-a"',
      );
  });

  it("reports malformed JSON with the input path", async () => {
    const directory = await mkdtemp(join(tmpdir(), "view-map-test-"));
    const path = join(directory, "broken.geojson");
    await writeFile(path, "{broken", "utf8");

    await expect(readFeatureCollectionFile(path)).rejects.toThrow(
      `invalid GeoJSON in ${path}`,
    );
  });
});
