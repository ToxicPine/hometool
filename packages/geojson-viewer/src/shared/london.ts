import type { Bounds } from "./types.ts";

// Greater London bounding box, with a small practical edge allowance.
export const LONDON_BOUNDS: Bounds = [-0.5104, 51.2867, 0.3341, 51.6919];

export function containsCoordinate(
  bounds: Bounds,
  [longitude, latitude]: readonly [number, number],
): boolean {
  return (
    longitude >= bounds[0] &&
    longitude <= bounds[2] &&
    latitude >= bounds[1] &&
    latitude <= bounds[3]
  );
}

export function intersectBounds(
  requestedBounds: Bounds,
  allowedBounds: Bounds,
): Bounds | null {
  const intersection: Bounds = [
    Math.max(requestedBounds[0], allowedBounds[0]),
    Math.max(requestedBounds[1], allowedBounds[1]),
    Math.min(requestedBounds[2], allowedBounds[2]),
    Math.min(requestedBounds[3], allowedBounds[3]),
  ];
  return intersection[0] < intersection[2] && intersection[1] < intersection[3]
    ? intersection
    : null;
}
