import type { MultiPolygon, Polygon, Position } from "geojson";
import { SpareroomError } from "./http.ts";

export interface BoundingBoxQuery {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

function* positionsOf(geometry: Polygon | MultiPolygon): Iterable<Position> {
  const polygons = geometry.type === "Polygon"
    ? [geometry.coordinates]
    : geometry.coordinates;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      yield* ring;
    }
  }
}

/**
 * The centre-plus-spans box SpareRoom's search API takes in place of a
 * shape. SpareRoom has no polygon search, so the box around the region is
 * what is asked for, and the caller cuts the answer back down to the
 * region afterwards.
 *
 * The deltas are the box's full width and height — the served results
 * reach centre ± delta/2, measured live — so they are the spans verbatim,
 * not halved.
 */
export function boundingBoxQuery(
  geometry: Polygon | MultiPolygon,
): BoundingBoxQuery {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const [longitude, latitude] of positionsOf(geometry)) {
    minLat = Math.min(minLat, latitude);
    maxLat = Math.max(maxLat, latitude);
    minLon = Math.min(minLon, longitude);
    maxLon = Math.max(maxLon, longitude);
  }
  if (!Number.isFinite(minLat)) {
    throw new SpareroomError("the selected region has no coordinates");
  }
  // Naive min/max cannot box a shape that crosses the antimeridian — it
  // would produce a near-world-wide box on the wrong side of the planet.
  // SpareRoom only lists the UK, so the case is refused, not handled.
  if (maxLon - minLon > 180) {
    throw new SpareroomError(
      "the selected region crosses the antimeridian, which SpareRoom's UK search cannot mean",
    );
  }
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLon + maxLon) / 2,
    latitudeDelta: maxLat - minLat,
    longitudeDelta: maxLon - minLon,
  };
}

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
