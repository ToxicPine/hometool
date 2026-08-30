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
      // Ids are compared as text, so the number 1 and the string "1" collide
      // and the second of them is renamed. A fresh uuid collides with
      // nothing, so one attempt always settles it.
      const id = feature.id === undefined || used.has(String(feature.id))
        ? crypto.randomUUID()
        : feature.id;
      used.add(String(id));
      return { ...feature, id };
    }),
  };
}
