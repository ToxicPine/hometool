import { type FeatureStore, loadFeatureStore } from "./geojson.server.ts";

let featureStorePromise: Promise<FeatureStore> | undefined;

export function getFeatureStore(): Promise<FeatureStore> {
  const featureCollectionPath = process.env.HOMETOOL_GEOJSON_PATH;
  if (
    featureCollectionPath === undefined || featureCollectionPath.length === 0
  ) {
    throw new Error(
      "GeoJSON input is not configured; start the app with 'npm run dev -- <feature-collection.geojson>'",
    );
  }
  featureStorePromise ??= loadFeatureStore(featureCollectionPath);
  return featureStorePromise;
}
