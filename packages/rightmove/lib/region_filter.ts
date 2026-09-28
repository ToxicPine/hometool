import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import type { RegionFeature } from "@hometool/geojson";
import type { ListingSummary } from "./schemas.ts";

/**
 * Applies the original GeoJSON boundary after Rightmove has searched the
 * hole-filled outer rings or enclosing rectangles for collapsed polygons.
 * Listings without coordinates cannot be proven to be in the exact region
 * and are omitted.
 */
export function listingsWithinRegions(
  listings: readonly ListingSummary[],
  regions: readonly RegionFeature[],
): ListingSummary[] {
  return listings.filter((listing) => {
    if (listing.location === null || listing.location === undefined) {
      return false;
    }
    const point = [
      listing.location.longitude,
      listing.location.latitude,
    ];
    return regions.some((region) =>
      booleanPointInPolygon(point, region.geometry, { ignoreBoundary: false })
    );
  });
}
