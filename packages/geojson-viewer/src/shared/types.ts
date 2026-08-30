import type {
  FeatureCollection,
  GeoJsonProperties,
  MultiPolygon,
  Point,
  Polygon,
} from "geojson";
import { z } from "zod";
import { GeoJSONPointSchema } from "zod-geojson";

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

// What the client accepts back from its own API. The server builds these
// payloads from the types above, but the client cannot see that: decoding
// them again turns a drifted contract — or a proxy answering in the API's
// place — into one readable message instead of a half-drawn map. The
// annotations pin each schema to its interface, so they cannot drift either.

export const pointDetailSchema: z.ZodType<PointDetail> = z.object({
  id: z.string(),
  sourceFeatureId: z.string(),
  coordinates: z.tuple([z.number(), z.number()]),
  properties: z.record(z.string(), z.unknown()).nullable(),
});

export const viewportFeatureCollectionSchema: z.ZodType<
  FeatureCollection<Point, ViewportProperties>
> = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(z.object({
    type: z.literal("Feature"),
    geometry: GeoJSONPointSchema,
    properties: z.discriminatedUnion("cluster", [
      z.object({
        id: z.string(),
        cluster: z.literal(false),
        type: z.string(),
        color: z.string(),
      }),
      z.object({
        id: z.string(),
        cluster: z.literal(true),
        pointCount: z.number(),
        expansionZoom: z.number(),
        color: z.string(),
      }),
    ]),
  })),
});
