import type { GeoJsonProperties, MultiPolygon, Polygon } from "geojson";

export type Bounds = readonly [
  west: number,
  south: number,
  east: number,
  north: number,
];

export interface PolygonSummary {
  id: string;
  label: string;
  color: string;
  geometry: Polygon | MultiPolygon;
  properties: GeoJsonProperties;
}

/** One legend row per kind of point on the map, `label` "" being the untyped. */
export interface PointTypeSummary {
  label: string;
  color: string;
  count: number;
}

export interface MapBootstrap {
  sourceName: string;
  bounds: Bounds;
  polygons: PolygonSummary[];
  pointTypes: PointTypeSummary[];
  /** What the file held, including the parts the map cannot show. */
  summary: {
    featureCount: number;
    polygonCount: number;
    pointCount: number;
    /** Points the London clamp puts out of reach; still counted in the legend. */
    outOfBoundsPointCount: number;
    /** Features whose geometry is neither a point nor an area, e.g. a LineString. */
    ignoredGeometryCount: number;
  };
}

export interface ViewportPointProperties {
  id: string;
  cluster: false;
  type: string;
  color: string;
}

export interface ViewportClusterProperties {
  id: string;
  cluster: true;
  pointCount: number;
  expansionZoom: number;
  color: string;
}

export type ViewportProperties =
  | ViewportPointProperties
  | ViewportClusterProperties;

export interface PointDetail {
  id: string;
  sourceFeatureId: string;
  coordinates: [number, number];
  properties: GeoJsonProperties;
}
