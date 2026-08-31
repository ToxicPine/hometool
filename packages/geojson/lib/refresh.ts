import type { Feature, Point } from "geojson";
import { CliError } from "@hometool/cli/error";
import type { InputFeature, InputFeatureCollection } from "./format.ts";

/** A point a command has just produced, under an id it owns. */
export type KeyedPoint = Feature<Point> & { id: string | number };

export interface RefreshedPointLayer {
  features: (InputFeature | KeyedPoint)[];
  staleRemoved: number;
}

/**
 * Rebuilds the layer of points a command owns inside files it does not.
 *
 * Points whose id starts with `idPrefix` are the previous run's: they are
 * dropped and replaced by this run's `points`, so a listing that has sold or
 * a place that has closed leaves the map instead of lingering on it forever.
 * Every other feature passes through untouched, in the order it was read,
 * and `staleRemoved` counts the previous points this run did not bring back.
 */
export function refreshKeyedPoints(
  { collections, idPrefix, points }: {
    collections: Iterable<InputFeatureCollection>;
    idPrefix: string;
    points: Iterable<KeyedPoint>;
  },
): RefreshedPointLayer {
  const featuresById = new Map<string, InputFeature | KeyedPoint>();
  const previousRunIds = new Set<string>();
  for (const collection of collections) {
    for (const feature of collection.features) {
      const id = String(feature.id);
      if (id.startsWith(idPrefix) && feature.geometry.type === "Point") {
        previousRunIds.add(id);
        continue;
      }
      featuresById.set(id, feature);
    }
  }
  const writtenIds = new Set<string>();
  for (const point of points) {
    const id = String(point.id);
    // Refreshing an earlier run's point is the point — and those are already
    // out of the map — so any other holder of the id is a feature this run
    // does not own, a Point included; replacing it quietly is data loss. The
    // one id this run may write twice is its own: overlapping regions find
    // the same place more than once, and that is still one place.
    const clash = featuresById.get(id);
    if (clash !== undefined && !writtenIds.has(id)) {
      throw new CliError(
        `feature id ${
          JSON.stringify(id)
        } is already used by a ${clash.geometry.type} feature this run does not own`,
      );
    }
    writtenIds.add(id);
    featuresById.set(id, point);
  }
  return {
    features: [...featuresById.values()],
    staleRemoved: [...previousRunIds].filter((id) => !featuresById.has(id))
      .length,
  };
}
