import { type FeatureStore, loadFeatureStore } from "./geojson.server.ts";

let featureStorePromise: Promise<FeatureStore> | undefined;

export async function getFeatureStore(): Promise<FeatureStore> {
  const featureCollectionPath = process.env.HOMETOOL_GEOJSON_PATH;
  if (
    featureCollectionPath === undefined || featureCollectionPath.length === 0
  ) {
    throw new Error(
      "GeoJSON input is not configured; start the app with 'npm run dev -- <feature-collection.geojson>'",
    );
  }
  // Never memoize a rejection: one bad read at startup must not turn into
  // a permanent 500 that outlives the problem.
  featureStorePromise ??= loadFeatureStore(featureCollectionPath).catch(
    (error: unknown) => {
      featureStorePromise = undefined;
      throw error;
    },
  );
  return featureStorePromise;
}
