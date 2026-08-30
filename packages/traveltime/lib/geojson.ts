import {
  type InputFeatureCollection,
  parseUnkeyedFeatureCollection,
} from "@hometool/geojson";

export function withFeatureIds(payload: unknown): InputFeatureCollection {
  const collection = parseUnkeyedFeatureCollection(
    payload,
    "TravelTime API response",
  );
  const used = new Set<string>();
  return {
    ...collection,
    features: collection.features.map((feature) => {
      let id = feature.id;
      while (id === undefined || used.has(String(id))) {
        id = crypto.randomUUID();
      }
      used.add(String(id));
      return { ...feature, id };
    }),
  };
}
