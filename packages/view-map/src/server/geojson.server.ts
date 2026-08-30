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
import {
  colorForPointType,
  readPointType,
  UNTYPED_POINT_COLOR,
  UNTYPED_POINT_TYPE,
} from "../shared/point-type.ts";
import type {
  Bounds,
  MapBootstrap,
  PointDetail,
  PointTypeSummary,
  PolygonSummary,
  ViewportProperties,
} from "../shared/types.ts";

interface PointIndexProperties {
  id: string;
  type: string;
  color: string;
}

// A cluster is drawn in its members' colour while they agree, and neutral once
// they do not, so zooming resolves a grey blob into coloured ones.
interface ClusterColor {
  color: string;
}

type PointIndexFeature = Feature<Point, PointIndexProperties>;
type PointIndex = Supercluster<PointIndexProperties, ClusterColor>;
type ClusterFeature = Feature<
  Point,
  Supercluster.ClusterProperties & Partial<PointIndexProperties> & ClusterColor
>;

// One index per set of hidden types, built when the legend first asks for it.
// A viewer only reaches new combinations by clicking, so a handful of recent
// ones is plenty; the index that hides nothing is never evicted.
const MAX_CACHED_POINT_INDEXES = 8;

const UNFILTERED_KEY = JSON.stringify([]);

export interface FeatureStore {
  bootstrap: MapBootstrap;
  pointDetails: ReadonlyMap<string, PointDetail>;
  pointFeatures: readonly PointIndexFeature[];
  pointIndexes: Map<string, PointIndex>;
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

function createPointIndex(features: readonly PointIndexFeature[]): PointIndex {
  return new Supercluster<PointIndexProperties, ClusterColor>({
    minZoom: 0,
    maxZoom: 20,
    radius: 44,
    map: ({ color }) => ({ color }),
    reduce: (accumulated, { color }) => {
      if (accumulated.color !== color) accumulated.color = UNTYPED_POINT_COLOR;
    },
  }).load([...features]);
}

export function createFeatureStore(
  collection: FeatureCollection,
  sourceName = "GeoJSON",
): FeatureStore {
  const pointDetails = new Map<string, PointDetail>();
  const pointFeatures: PointIndexFeature[] = [];
  const polygons: PolygonSummary[] = [];
  const pointTypes = new Map<string, PointTypeSummary>();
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
      const type = readPointType(properties) ?? UNTYPED_POINT_TYPE;
      const color = colorForPointType(type);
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
          properties: { id: pointId, type, color },
          geometry: { type: "Point", coordinates: pair },
        });
        const summary = pointTypes.get(type);
        if (summary === undefined) {
          pointTypes.set(type, { label: type, color, count: 1 });
        } else summary.count++;
      });
      continue;
    }
    ignoredGeometryCount++;
  }

  return {
    bootstrap: {
      sourceName,
      bounds: LONDON_BOUNDS,
      polygons,
      // Commonest kind first, and the points that named no kind last: they are
      // the residue of the legend rather than an entry in it.
      pointTypes: [...pointTypes.values()].sort((left, right) =>
        Number(left.label === UNTYPED_POINT_TYPE) -
          Number(right.label === UNTYPED_POINT_TYPE) ||
        right.count - left.count ||
        left.label.localeCompare(right.label)
      ),
      summary: {
        featureCount: collection.features.length,
        polygonCount: polygons.length,
        pointCount: pointFeatures.length,
        ignoredGeometryCount,
      },
    },
    pointDetails,
    pointFeatures,
    pointIndexes: new Map([[UNFILTERED_KEY, createPointIndex(pointFeatures)]]),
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

function pointIndexHiding(
  store: FeatureStore,
  hiddenTypes: readonly string[],
): PointIndex {
  const hidden = new Set(hiddenTypes);
  // JSON rather than a join, so that hiding the untyped bucket — whose
  // label is the empty string — cannot read back as hiding nothing at all.
  const key = JSON.stringify([...hidden].sort());
  const cached = store.pointIndexes.get(key);
  if (cached !== undefined) return cached;
  const index = createPointIndex(
    store.pointFeatures.filter(({ properties }) =>
      !hidden.has(properties.type)
    ),
  );
  for (const evictable of store.pointIndexes.keys()) {
    if (store.pointIndexes.size < MAX_CACHED_POINT_INDEXES) break;
    if (evictable !== UNFILTERED_KEY) store.pointIndexes.delete(evictable);
  }
  store.pointIndexes.set(key, index);
  return index;
}

export function getPointFeaturesInViewport(
  store: FeatureStore,
  bounds: Bounds,
  zoom: number,
  hiddenTypes: readonly string[] = [],
): FeatureCollection<Point, ViewportProperties> {
  const pointIndex = pointIndexHiding(store, hiddenTypes);
  const clusters = pointIndex.getClusters(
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
            expansionZoom: pointIndex.getClusterExpansionZoom(clusterId),
            color: feature.properties.color,
          },
        };
      }
      const { id, type, color } = feature.properties;
      if (typeof id !== "string" || typeof type !== "string") {
        throw new Error("point index returned a feature without an id");
      }
      return {
        type: "Feature",
        id,
        geometry: feature.geometry,
        properties: { id, cluster: false, type, color },
      };
    }),
  };
}
