import type { MultiPolygon, Polygon, Position } from "geojson";
import { decodePolyline, encodePolyline, type LatLng } from "./polyline.ts";

/** Whether at least one polygon component has an interior ring. */
export function perimeterHasHoles(perimeter: Polygon | MultiPolygon): boolean {
  const polygons =
    perimeter.type === "Polygon"
      ? [perimeter.coordinates]
      : perimeter.coordinates;
  return polygons.some((rings) => rings.length > 1);
}

// Rightmove accepts exactly one encoded polyline per search request and has no
// representation for interior rings. A MultiPolygon becomes one polyline per
// outer ring (one request each), with any holes deliberately filled. Commands
// that return listings can then cut the candidates back to the original shape.
export function perimeterToPolylines(
  perimeter: Polygon | MultiPolygon,
): string[] {
  const polygons =
    perimeter.type === "Polygon"
      ? [perimeter.coordinates]
      : perimeter.coordinates;
  return polygons.map((rings) =>
    encodePolyline(
      rings[0].map(([longitude, latitude]): LatLng => [latitude, longitude]),
    ),
  );
}

export function polylinesToPerimeter(
  polylines: readonly string[],
): Polygon | MultiPolygon {
  const polygons = polylines.map((polyline) => {
    const ring: Position[] = decodePolyline(polyline).map(
      ([latitude, longitude]) => [longitude, latitude],
    );
    const [first] = ring;
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([...first]);
    }
    return [ring];
  });
  return polygons.length === 1
    ? { type: "Polygon", coordinates: polygons[0] }
    : { type: "MultiPolygon", coordinates: polygons };
}

export function userDefinedAreaIdentifier(polyline: string): string {
  return `USERDEFINEDAREA^${JSON.stringify({ polylines: polyline })}`;
}

export function savedAreaIdentifier(id: number): string {
  return `USERDEFINEDAREA^${JSON.stringify({ id })}`;
}
