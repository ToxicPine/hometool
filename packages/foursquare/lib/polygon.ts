import type { MultiPolygon, Polygon, Position } from "geojson";
import type { BoundingBox } from "./grid.ts";

// Isochrones carry thousands of edges, so testing every point against every
// edge is the thing to avoid. Edges are bucketed into horizontal bands once;
// a point then only tests the edges that span its own latitude.

const BANDS = 256;

interface Edge {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PreparedPolygon {
  box: BoundingBox;
  bands: Edge[][];
  bandHeight: number;
}

function rings(perimeter: Polygon | MultiPolygon): Position[][] {
  return perimeter.type === "Polygon"
    ? perimeter.coordinates
    : perimeter.coordinates.flat();
}

export function preparePolygon(
  perimeter: Polygon | MultiPolygon,
): PreparedPolygon {
  const edges: Edge[] = [];
  let minLongitude = Infinity,
    minLatitude = Infinity;
  let maxLongitude = -Infinity,
    maxLatitude = -Infinity;
  for (const ring of rings(perimeter)) {
    for (let i = 0; i < ring.length; i++) {
      const [x0, y0] = ring[i];
      const [x1, y1] = ring[(i + 1) % ring.length];
      if (y0 !== y1) {
        edges.push({ x0, y0, x1, y1 });
      }
      minLongitude = Math.min(minLongitude, x0);
      maxLongitude = Math.max(maxLongitude, x0);
      minLatitude = Math.min(minLatitude, y0);
      maxLatitude = Math.max(maxLatitude, y0);
    }
  }
  const bandHeight = (maxLatitude - minLatitude) / BANDS || 1;
  const bands: Edge[][] = Array.from({ length: BANDS }, () => []);
  for (const edge of edges) {
    const low = Math.min(edge.y0, edge.y1);
    const high = Math.max(edge.y0, edge.y1);
    const first = Math.max(0, Math.floor((low - minLatitude) / bandHeight));
    const last = Math.min(
      BANDS - 1,
      Math.floor((high - minLatitude) / bandHeight),
    );
    for (let band = first; band <= last; band++) {
      bands[band].push(edge);
    }
  }
  return {
    box: { minLatitude, minLongitude, maxLatitude, maxLongitude },
    bands,
    bandHeight,
  };
}

// Even-odd crossing count, which treats interior rings as holes without the
// caller having to say which rings those are.
export function contains(
  prepared: PreparedPolygon,
  longitude: number,
  latitude: number,
): boolean {
  const { box } = prepared;
  if (
    longitude < box.minLongitude ||
    longitude > box.maxLongitude ||
    latitude < box.minLatitude ||
    latitude > box.maxLatitude
  ) {
    return false;
  }
  const band = Math.min(
    prepared.bands.length - 1,
    Math.max(0, Math.floor((latitude - box.minLatitude) / prepared.bandHeight)),
  );
  let inside = false;
  for (const edge of prepared.bands[band]) {
    if (edge.y0 > latitude !== edge.y1 > latitude) {
      const crossing =
        edge.x0 +
        ((latitude - edge.y0) / (edge.y1 - edge.y0)) * (edge.x1 - edge.x0);
      if (crossing > longitude) {
        inside = !inside;
      }
    }
  }
  return inside;
}
