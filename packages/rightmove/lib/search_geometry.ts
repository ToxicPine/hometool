import type { MultiPolygon, Polygon, Position } from "geojson";
import { decodePolyline, encodePolyline } from "./polyline.ts";
import { perimeterHasHoles, perimeterToPolylines } from "./perimeter.ts";

// Rightmove uses encoded polylines with five decimal places.
const COORDINATE_SCALE = 1e5;

/**
 * Encode search boundaries without losing components that collapse at Rightmove's
 * precision. Callers must filter results against the original geometry when
 * holes are filled or collapsed rings are replaced with enclosing rectangles.
 * Saved polylines alone do not retain that exact-geometry filter.
 */
export function prepareSearchGeometry(perimeter: Polygon | MultiPolygon): {
  polylines: string[];
  expandedPolygonCount: number;
  requiresFiltering: boolean;
} {
  const polygons =
    perimeter.type === "Polygon"
      ? [perimeter.coordinates]
      : perimeter.coordinates;
  let expandedPolygonCount = 0;
  const polylines = perimeterToPolylines(perimeter).map((polyline, index) => {
    if (!hasZeroEncodedArea(polyline)) return polyline;
    expandedPolygonCount++;
    return encodeEnclosingRectangle(polygons[index][0]);
  });
  return {
    polylines,
    expandedPolygonCount,
    requiresFiltering: expandedPolygonCount > 0 || perimeterHasHoles(perimeter),
  };
}

function hasZeroEncodedArea(polyline: string): boolean {
  // Integer grid coordinates relative to the first vertex avoid cancellation
  // when measuring sub-metre polygons far from the origin. Counting unique
  // vertices alone would miss rings with three or more collinear vertices.
  const points = decodePolyline(polyline).map(([latitude, longitude]) => [
    Math.round(longitude * COORDINATE_SCALE),
    Math.round(latitude * COORDINATE_SCALE),
  ]);
  const [originX, originY] = points[0];
  const twiceSignedArea = points.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = points[(index + 1) % points.length];
    return (
      sum +
      (x - originX) * (nextY - originY) -
      (nextX - originX) * (y - originY)
    );
  }, 0);
  return twiceSignedArea === 0;
}

function encodeEnclosingRectangle(ring: readonly Position[]): string {
  // Round outward and pad by one grid cell so the encoded rectangle contains
  // the original ring even when all its vertices round to the same point.
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [longitude, latitude] of ring) {
    west = Math.min(west, Math.floor(longitude * COORDINATE_SCALE) - 1);
    south = Math.min(south, Math.floor(latitude * COORDINATE_SCALE) - 1);
    east = Math.max(east, Math.ceil(longitude * COORDINATE_SCALE) + 1);
    north = Math.max(north, Math.ceil(latitude * COORDINATE_SCALE) + 1);
  }
  return encodePolyline([
    [south / COORDINATE_SCALE, west / COORDINATE_SCALE],
    [south / COORDINATE_SCALE, east / COORDINATE_SCALE],
    [north / COORDINATE_SCALE, east / COORDINATE_SCALE],
    [north / COORDINATE_SCALE, west / COORDINATE_SCALE],
    [south / COORDINATE_SCALE, west / COORDINATE_SCALE],
  ]);
}
