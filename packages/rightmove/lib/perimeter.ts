import type { MultiPolygon, Polygon, Position } from "geojson";
import { decodePolyline, encodePolyline, type LatLng } from "./polyline.ts";

function ringToPolyline(ring: Position[]): string {
  return encodePolyline(
    ring.map(([longitude, latitude]): LatLng => [latitude, longitude]),
  );
}

// Rightmove accepts exactly one encoded polyline per search request, so a
// MultiPolygon becomes one polyline per outer ring (one request each).
export function perimeterToPolylines(
  perimeter: Polygon | MultiPolygon,
): string[] {
  const polygons = perimeter.type === "Polygon"
    ? [perimeter.coordinates]
    : perimeter.coordinates;
  return polygons.map((rings) => {
    if (rings.length > 1) {
      throw new Error(
        "Rightmove perimeters cannot contain holes (interior rings)",
      );
    }
    return ringToPolyline(rings[0]);
  });
}

export function polylinesToPerimeter(
  polylines: readonly string[],
): Polygon | MultiPolygon {
  const polygons = polylines.map((polyline) => {
    const ring: Position[] = decodePolyline(polyline).map((
      [latitude, longitude],
    ) => [longitude, latitude]);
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
