import type { MultiPolygon, Polygon } from "geojson";
import {
  boundsOf,
  type BoxCoverOptions,
  coverWithRectangles,
  type Rectangle,
} from "./box_cover.ts";

export interface BoundingBoxQuery {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

export type BoundingBoxCoverOptions = BoxCoverOptions;

/** Expand a box around its centre until it has the requested span ratio. */
export function expandBoundingBoxToAspect(
  box: BoundingBoxQuery,
  longitudeToLatitudeRatio: number,
): BoundingBoxQuery {
  if (!(longitudeToLatitudeRatio > 0)) {
    throw new RangeError("longitudeToLatitudeRatio must be positive");
  }
  const currentRatio = box.longitudeDelta / box.latitudeDelta;
  return currentRatio < longitudeToLatitudeRatio
    ? {
        ...box,
        longitudeDelta: box.latitudeDelta * longitudeToLatitudeRatio,
      }
    : {
        ...box,
        latitudeDelta: box.longitudeDelta / longitudeToLatitudeRatio,
      };
}

function queryOf(rectangle: Rectangle): BoundingBoxQuery {
  const { west, south, east, north } = rectangle;
  return {
    latitude: (south + north) / 2,
    longitude: (west + east) / 2,
    latitudeDelta: north - south,
    longitudeDelta: east - west,
  };
}

/** The one coarse box around a polygon, principally useful for diagnostics. */
export function boundingBoxQuery(
  geometry: Polygon | MultiPolygon,
): BoundingBoxQuery {
  return queryOf(boundsOf(geometry));
}

/** Adaptively covers a polygon with a bounded number of SpareRoom queries. */
export function boundingBoxQueries(
  geometry: Polygon | MultiPolygon,
  options: BoundingBoxCoverOptions,
): BoundingBoxQuery[] {
  return coverWithRectangles(geometry, options).map(queryOf);
}

/**
 * SpareRoom calls full width/height "deltas": results reach the centre plus
 * or minus half of each value.
 */
export function boundingBoxParams(
  box: BoundingBoxQuery,
): Record<string, string> {
  return {
    latitude: String(box.latitude),
    longitude: String(box.longitude),
    latitude_delta: String(box.latitudeDelta),
    longitude_delta: String(box.longitudeDelta),
  };
}
