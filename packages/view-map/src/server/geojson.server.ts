import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type {
  Feature,
  FeatureCollection,
  GeoJsonProperties,
  MultiPoint,
  MultiPolygon,
  Point,
  Polygon,
} from "geojson";
import Supercluster from "supercluster";
import { z } from "zod";
import { GeoJSONFeatureCollectionSchema } from "zod-geojson";
import { LONDON_BOUNDS } from "../shared/london.ts";
import type {
  Bounds,
  MapBootstrap,
  PointDetail,
  PolygonSummary,
  ViewportProperties,
} from "../shared/types.ts";

type PointIndexFeature = Feature<Point, { id: string }>;
type ClusterFeature = Feature<
  Point,
  Supercluster.ClusterProperties & { id?: string }
>;

export interface FeatureStore {
  bootstrap: MapBootstrap;
  pointDetails: ReadonlyMap<string, PointDetail>;
  pointIndex: Supercluster<{ id: string }, Supercluster.AnyProps>;
}

function isUsableSourceId(value: unknown): value is string | number {
  return (typeof value === "string" && value.trim().length > 0) ||
    (typeof value === "number" && Number.isFinite(value));
}

function formatFirstValidationIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (issue === undefined) return "invalid GeoJSON";
  return issue.path.length === 0
    ? issue.message
    : `${issue.path.map(String).join(".")}: ${issue.message}`;
}

function colorForPolygon(index: number): string {
  const hue = Math.round(((25 + index * 137.508) % 360) * 10) / 10;
  return `oklch(58% 0.16 ${hue})`;
}

function polygonLabel(properties: GeoJsonProperties, id: string): string {
  if (properties !== null) {
    for (const key of ["name", "title", "label"]) {
      const candidate = properties[key];
      if (typeof candidate === "string" && candidate.trim().length > 0) {
        return candidate;
      }
    }
  }
  return id;
}

export function parseFeatureCollection(
  document: unknown,
  sourceName = "GeoJSON",
): FeatureCollection {
  if (
    typeof document === "object" && document !== null &&
    "features" in document &&
    Array.isArray(document.features)
  ) {
    const featureIds = new Set<string>();
    document.features.forEach((feature, index) => {
      if (typeof feature !== "object" || feature === null) return;
      const id = "id" in feature ? feature.id : undefined;
      if (!isUsableSourceId(id)) {
        throw new Error(
          `invalid GeoJSON in ${sourceName}: features.${index}.id: ` +
            "expected a non-empty string or finite number",
        );
      }
      const normalized = String(id);
      if (featureIds.has(normalized)) {
        throw new Error(
          `invalid GeoJSON in ${sourceName}: features.${index}.id: ` +
            `duplicate feature id ${JSON.stringify(normalized)}`,
        );
      }
      featureIds.add(normalized);
    });
  }
  const validationResult = GeoJSONFeatureCollectionSchema.safeParse(document);
  if (!validationResult.success) {
    throw new Error(
      `invalid GeoJSON in ${sourceName}: ${
        formatFirstValidationIssue(validationResult.error)
      }`,
    );
  }
  return validationResult.data as FeatureCollection;
}

export async function readFeatureCollectionFile(
  filePath: string,
): Promise<FeatureCollection> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error: unknown) {
    throw new Error(
      `could not read ${filePath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (error: unknown) {
    throw new Error(
      `invalid GeoJSON in ${filePath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  return parseFeatureCollection(document, filePath);
}

export function createFeatureStore(
  collection: FeatureCollection,
  sourceName = "GeoJSON",
): FeatureStore {
  const pointDetails = new Map<string, PointDetail>();
  const pointFeatures: PointIndexFeature[] = [];
  const polygons: PolygonSummary[] = [];
  let ignoredGeometryCount = 0;

  for (const feature of collection.features) {
    if (!isUsableSourceId(feature.id)) {
      throw new Error("feature collection was not validated before indexing");
    }
    const id = String(feature.id);
    const properties = feature.properties ?? null;
    if (
      feature.geometry?.type === "Polygon" ||
      feature.geometry?.type === "MultiPolygon"
    ) {
      const geometry = feature.geometry as Polygon | MultiPolygon;
      polygons.push({
        id,
        label: polygonLabel(properties, id),
        color: colorForPolygon(polygons.length),
        geometry,
        properties,
      });
      continue;
    }
    if (
      feature.geometry?.type === "Point" ||
      feature.geometry?.type === "MultiPoint"
    ) {
      const geometry = feature.geometry as Point | MultiPoint;
      const coordinates = geometry.type === "Point"
        ? [geometry.coordinates]
        : geometry.coordinates;
      coordinates.forEach((coordinate, coordinateIndex) => {
        const pointId = geometry.type === "Point"
          ? id
          : `${id}:point:${coordinateIndex + 1}`;
        const pair: [number, number] = [coordinate[0], coordinate[1]];
        pointDetails.set(pointId, {
          id: pointId,
          sourceFeatureId: id,
          coordinates: pair,
          properties,
        });
        pointFeatures.push({
          type: "Feature",
          id: pointId,
          properties: { id: pointId },
          geometry: { type: "Point", coordinates: pair },
        });
      });
      continue;
    }
    ignoredGeometryCount++;
  }

  const pointIndex = new Supercluster<{ id: string }, Supercluster.AnyProps>({
    minZoom: 0,
    maxZoom: 20,
    radius: 44,
  }).load(pointFeatures);
  return {
    bootstrap: {
      sourceName,
      bounds: LONDON_BOUNDS,
      polygons,
      summary: {
        featureCount: collection.features.length,
        polygonCount: polygons.length,
        pointCount: pointFeatures.length,
        ignoredGeometryCount,
      },
    },
    pointDetails,
    pointIndex,
  };
}

export async function loadFeatureStore(
  filePath: string,
): Promise<FeatureStore> {
  return createFeatureStore(
    await readFeatureCollectionFile(filePath),
    basename(filePath),
  );
}

export function getPointFeaturesInViewport(
  store: FeatureStore,
  bounds: Bounds,
  zoom: number,
): FeatureCollection<Point, ViewportProperties> {
  const clusters = store.pointIndex.getClusters(
    [...bounds],
    zoom,
  ) as ClusterFeature[];
  return {
    type: "FeatureCollection",
    features: clusters.map((feature) => {
      if (feature.properties.cluster === true) {
        const clusterId = feature.properties.cluster_id;
        return {
          type: "Feature",
          id: `cluster:${clusterId}`,
          geometry: feature.geometry,
          properties: {
            id: `cluster:${clusterId}`,
            cluster: true,
            pointCount: feature.properties.point_count,
            expansionZoom: store.pointIndex.getClusterExpansionZoom(clusterId),
          },
        };
      }
      const id = feature.properties.id;
      if (typeof id !== "string") {
        throw new Error("point index returned a feature without an id");
      }
      return {
        type: "Feature",
        id,
        geometry: feature.geometry,
        properties: { id, cluster: false },
      };
    }),
  };
}
