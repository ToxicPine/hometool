import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type {
  Feature,
  FeatureCollection,
  GeoJsonProperties,
  Point,
} from "geojson";
import Supercluster from "supercluster";
import { z } from "zod";
import {
  GeoJSONFeatureCollectionSchema,
  GeoJSONFeatureSchema,
} from "zod-geojson";
import { containsCoordinate, LONDON_BOUNDS } from "../shared/london.ts";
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

// What getClusters returns: either a cluster supercluster built, or one of the
// leaves that went in. A union rather than an intersection, so "a cluster
// without a point count" and "a point without an id" are unwritable.
type ClusterFeature = Feature<
  Point,
  (Supercluster.ClusterProperties & ClusterColor) | PointIndexProperties
>;

// One index per set of hidden types, built when the legend first asks for it.
// A viewer only reaches new combinations by clicking, so a handful is plenty;
// the index that hides nothing is never evicted.
const MAX_CACHED_POINT_INDEXES = 8;

/**
 * The cache key for an index that hides `hiddenTypes`. JSON rather than a
 * join, so that hiding the untyped bucket — whose label is the empty string —
 * cannot read back as hiding nothing at all.
 */
export function pointIndexKey(hiddenTypes: Iterable<string>): string {
  return JSON.stringify([...new Set(hiddenTypes)].sort());
}

const UNFILTERED_KEY = pointIndexKey([]);

export interface FeatureStore {
  bootstrap: MapBootstrap;
  pointDetails: ReadonlyMap<string, PointDetail>;
  pointFeatures: readonly PointIndexFeature[];
  pointIndexes: Map<string, PointIndex>;
}

// Every feature carries an id: the map indexes points by it and the point API
// addresses them by it, so a feature without one has nothing to serve.
const featureIdSchema = z.custom<string | number>(
  (id) =>
    (typeof id === "string" && id.trim().length > 0) ||
    (typeof id === "number" && Number.isFinite(id)),
  { error: "expected a non-empty string or finite number" },
);

/** A FeatureCollection every feature of which is addressable by its id. */
export type KeyedFeatureCollection =
  & Omit<FeatureCollection, "features">
  & { features: (Feature & { id: string | number })[] };

const keyedFeatureCollectionSchema: z.ZodType<KeyedFeatureCollection, unknown> =
  GeoJSONFeatureCollectionSchema.safeExtend({
    features: z.array(GeoJSONFeatureSchema.safeExtend({ id: featureIdSchema })),
  }).superRefine(({ features }, ctx) => {
    const seen = new Set<string>();
    features.forEach(({ id }, index) => {
      const key = String(id);
      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: ["features", index, "id"],
          message: `duplicate feature id ${JSON.stringify(key)}`,
        });
      }
      seen.add(key);
    });
  });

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
): KeyedFeatureCollection {
  const parsed = keyedFeatureCollectionSchema.safeParse(document);
  if (parsed.success) return parsed.data;
  // Every issue, not just the first: a missing id must not hide the
  // coordinate error that is actually worth fixing.
  throw new Error(
    `invalid GeoJSON in ${sourceName}:\n${z.prettifyError(parsed.error)}`,
  );
}

export async function readFeatureCollectionFile(
  filePath: string,
): Promise<KeyedFeatureCollection> {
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
  collection: KeyedFeatureCollection,
  sourceName = "GeoJSON",
): FeatureStore {
  const pointDetails = new Map<string, PointDetail>();
  const pointFeatures: PointIndexFeature[] = [];
  const polygons: PolygonSummary[] = [];
  const pointTypes = new Map<string, PointTypeSummary>();
  let ignoredGeometryCount = 0;
  let outOfBoundsPointCount = 0;

  for (const feature of collection.features) {
    const id = String(feature.id);
    const properties = feature.properties ?? null;
    const { geometry } = feature;
    if (geometry.type === "Polygon" || geometry.type === "MultiPolygon") {
      polygons.push({
        id,
        label: polygonLabel(properties, id),
        color: colorForPolygon(polygons.length),
        geometry,
        properties,
      });
      continue;
    }
    if (geometry.type !== "Point" && geometry.type !== "MultiPoint") {
      ignoredGeometryCount++;
      continue;
    }
    const coordinates = geometry.type === "Point"
      ? [geometry.coordinates]
      : geometry.coordinates;
    const type = readPointType(properties) ?? UNTYPED_POINT_TYPE;
    const color = colorForPointType(type);
    coordinates.forEach((coordinate, coordinateIndex) => {
      const pointId = geometry.type === "Point"
        ? id
        : `${id}:point:${coordinateIndex + 1}`;
      // Unique feature ids do not make the numbered MultiPoint ids unique: a
      // file may also hold a feature literally called "somewhere:point:1".
      if (pointDetails.has(pointId)) {
        throw new Error(
          `invalid GeoJSON in ${sourceName}: two features claim the point id ${
            JSON.stringify(pointId)
          }`,
        );
      }
      const pair: [number, number] = [coordinate[0], coordinate[1]];
      if (!containsCoordinate(LONDON_BOUNDS, pair)) outOfBoundsPointCount++;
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
        outOfBoundsPointCount,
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

function pointIndexForHiddenTypes(
  store: FeatureStore,
  hiddenTypes: readonly string[],
): PointIndex {
  // Hiding a type this file has never heard of hides nothing, so it must not
  // key an index of its own either: `?hide=` is client-controlled, and every
  // distinct spelling would otherwise cost a rebuild and a cache slot.
  const present = new Set(store.bootstrap.pointTypes.map(({ label }) => label));
  const hidden = new Set(hiddenTypes.filter((type) => present.has(type)));
  const key = pointIndexKey(hidden);
  const cached = store.pointIndexes.get(key);
  if (cached !== undefined) {
    // Re-inserted so that the Map's insertion order reads oldest-used first.
    store.pointIndexes.delete(key);
    store.pointIndexes.set(key, cached);
    return cached;
  }
  const index = createPointIndex(
    store.pointFeatures.filter(({ properties }) =>
      !hidden.has(properties.type)
    ),
  );
  for (const evictable of [...store.pointIndexes.keys()]) {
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
  hiddenTypes: readonly string[],
): FeatureCollection<Point, ViewportProperties> {
  const pointIndex = pointIndexForHiddenTypes(store, hiddenTypes);
  const clusters = pointIndex.getClusters(
    [...bounds],
    zoom,
  ) as ClusterFeature[];
  return {
    type: "FeatureCollection",
    features: clusters.map((feature) => {
      if ("cluster" in feature.properties) {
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
      return {
        type: "Feature",
        id,
        geometry: feature.geometry,
        properties: { id, cluster: false, type, color },
      };
    }),
  };
}
