import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getFeatureStore } from "../src/server/store.server.ts";
import { TEST_COLLECTION } from "./fixtures.ts";

describe("feature store", () => {
  it("refuses to run unconfigured", () => {
    delete process.env.HOMETOOL_GEOJSON_PATH;
    expect(() => getFeatureStore()).toThrow("not configured");
  });

  it("does not memoize a failed load", async () => {
    const dir = await mkdtemp(join(tmpdir(), "store-"));
    const path = join(dir, "map.geojson");
    process.env.HOMETOOL_GEOJSON_PATH = path;

    // The file does not exist yet: the load fails...
    await expect(getFeatureStore()).rejects.toThrow();

    // ...and once the file appears, the same getter must recover rather
    // than serve the memoized rejection forever.
    await writeFile(path, JSON.stringify(TEST_COLLECTION));
    const store = await getFeatureStore();
    expect(store.pointDetails.size).toBeGreaterThan(0);
  });
});
