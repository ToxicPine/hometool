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

export interface MapBootstrap {
  sourceName: string;
  bounds: Bounds;
  polygons: PolygonSummary[];
  summary: {
    featureCount: number;
    polygonCount: number;
    pointCount: number;
    ignoredGeometryCount: number;
  };
}

export interface ViewportPointProperties {
  id: string;
  cluster: false;
}

export interface ViewportClusterProperties {
  id: string;
  cluster: true;
  pointCount: number;
  expansionZoom: number;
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
