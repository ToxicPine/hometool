import { join } from "@std/path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TEST_COLLECTION } from "./fixtures.ts";

// The store memoizes its promise for the life of the module, so each test
// takes a fresh copy rather than whatever the previous one left loaded.
async function freshStoreModule() {
  vi.resetModules();
  return await import("../src/server/store.server.ts");
}

describe("feature store", () => {
  const configuredPath = Deno.env.get("HOMETOOL_GEOJSON_PATH");

  afterEach(() => {
    if (configuredPath === undefined) Deno.env.delete("HOMETOOL_GEOJSON_PATH");
    else Deno.env.set("HOMETOOL_GEOJSON_PATH", configuredPath);
  });

  it("refuses to run unconfigured", async () => {
    Deno.env.delete("HOMETOOL_GEOJSON_PATH");
    const { getFeatureStore } = await freshStoreModule();

    await expect(getFeatureStore()).rejects.toThrow("not configured");
  });

  it("does not memoize a failed load", async () => {
    const directory = await Deno.makeTempDir({ prefix: "store-" });
    const path = join(directory, "map.geojson");
    Deno.env.set("HOMETOOL_GEOJSON_PATH", path);
    const { getFeatureStore } = await freshStoreModule();

    // The file does not exist yet: the load fails...
    await expect(getFeatureStore()).rejects.toThrow(`could not read ${path}`);

    // ...and once the file appears, the same getter must recover rather
    // than serve the memoized rejection forever.
    await Deno.writeTextFile(path, JSON.stringify(TEST_COLLECTION));
    const store = await getFeatureStore();
    expect(store.pointDetails.size).toBeGreaterThan(0);
  });
});
