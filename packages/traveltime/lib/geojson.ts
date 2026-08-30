/**
 * Features in this repo carry a unique id, so that other tools can select one
 * out of a file (`--region <path>#<id>`) and recognise it again on a later
 * run. TravelTime's GeoJSON has no ids, so anonymous shapes are given a random
 * one here, the way the map commands do for geometry they invent.
 */
function randomFeatureId(): string {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(6)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

function featureId(feature: unknown): string | undefined {
  if (feature === null || typeof feature !== "object") {
    return undefined;
  }
  const { id } = feature as { id?: unknown };
  return typeof id === "string" || typeof id === "number"
    ? String(id)
    : undefined;
}

export function withFeatureIds(payload: unknown): unknown {
  if (
    payload === null || typeof payload !== "object" ||
    (payload as { type?: unknown }).type !== "FeatureCollection"
  ) {
    return payload;
  }
  const { features } = payload as { features?: unknown };
  if (!Array.isArray(features)) {
    return payload;
  }
  const used = new Set<string>();
  for (const feature of features) {
    const id = featureId(feature);
    if (id !== undefined) {
      used.add(id);
    }
  }
  return {
    ...payload,
    features: features.map((feature) => {
      if (feature === null || typeof feature !== "object") {
        return feature;
      }
      if (featureId(feature) !== undefined) {
        return feature;
      }
      let id = randomFeatureId();
      while (used.has(id)) {
        id = randomFeatureId();
      }
      used.add(id);
      const { type, ...rest } = feature as { type?: unknown };
      return { type, id, ...rest };
    }),
  };
}
