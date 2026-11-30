import { writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TEST_COLLECTION } from "./fixtures.ts";

// The store memoizes its promise for the life of the module, so each test
// takes a fresh copy rather than whatever the previous one left loaded.
async function freshStoreModule() {
  vi.resetModules();
  return await import("../src/server/store.server.ts");
}

describe("feature store", () => {
  const configuredPath = process.env["HOMETOOL_GEOJSON_PATH"];

  afterEach(() => {
    if (configuredPath === undefined)
      delete process.env["HOMETOOL_GEOJSON_PATH"];
    else process.env["HOMETOOL_GEOJSON_PATH"] = configuredPath;
  });

  it("refuses to run unconfigured", async () => {
    delete process.env["HOMETOOL_GEOJSON_PATH"];
    const { getFeatureStore } = await freshStoreModule();

    await expect(getFeatureStore()).rejects.toThrow("not configured");
  });

  it("does not memoize a failed load", async () => {
    const directory = await mkdtemp(`${tmpdir()}/${"store-"}`);
    const path = join(directory, "map.geojson");
    process.env["HOMETOOL_GEOJSON_PATH"] = path;
    const { getFeatureStore } = await freshStoreModule();

    // The file does not exist yet: the load fails...
    await expect(getFeatureStore()).rejects.toThrow(`could not read ${path}`);

    // ...and once the file appears, the same getter must recover rather
    // than serve the memoized rejection forever.
    await writeFile(path, JSON.stringify(TEST_COLLECTION));
    const store = await getFeatureStore();
    expect(store.pointDetails.size).toBeGreaterThan(0);
  });
});
