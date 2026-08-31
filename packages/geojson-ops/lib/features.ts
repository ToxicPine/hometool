import type {
  Feature,
  MultiPoint,
  MultiPolygon,
  Point,
  Polygon,
} from "geojson";
import type { InputFeature } from "@hometool/geojson";

export type PointFeature =
  & Feature<Point | MultiPoint>
  & { id: InputFeature["id"] }
  & Record<string, unknown>;

export type RegionFeature =
  & Feature<Polygon | MultiPolygon>
  & { id: InputFeature["id"] }
  & Record<string, unknown>;

export type SelectableFeature = PointFeature | RegionFeature;
export type SelectableKind = "point" | "region";
export type FeatureType = string | undefined;

export function selectableKind(
  feature: InputFeature,
): SelectableKind | undefined {
  switch (feature.geometry.type) {
    case "Point":
    case "MultiPoint":
      return "point";
    case "Polygon":
    case "MultiPolygon":
      return "region";
    default:
      return undefined;
  }
}

export function isPointFeature(feature: InputFeature): feature is PointFeature {
  return selectableKind(feature) === "point";
}

export function isRegionFeature(
  feature: InputFeature,
): feature is RegionFeature {
  return selectableKind(feature) === "region";
}

/** The workspace's domain type: a trimmed properties.type, or untyped. */
export function readFeatureType(feature: SelectableFeature): FeatureType {
  const type = feature.properties?.type;
  if (typeof type !== "string") return undefined;
  const trimmed = type.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

export function describeFeatureType(type: FeatureType): string {
  return type === undefined ? "undefined" : type;
}
