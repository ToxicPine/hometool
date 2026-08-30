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
    features: collection.features.map((feature, index) => {
      // Ids are compared as text, so the number 1 and the string "1" collide
      // and the second of them is renamed. The replacement names the
      // feature's position, so the same response always yields the same
      // ids and a path#id reference into saved output survives a re-run.
      let id: string | number | undefined = feature.id;
      if (id === undefined || used.has(String(id))) {
        id = `feature-${index}`;
        for (let round = 2; used.has(id); round++) {
          id = `feature-${index}-${round}`;
        }
      }
      used.add(String(id));
      return { ...feature, id };
    }),
  };
}
