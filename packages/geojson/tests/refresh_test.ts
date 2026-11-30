import { test } from "bun:test";
import { assertEquals, assertThrows } from "../../../tests/assert.ts";
import { CliError } from "@hometool/cli/error";
import {
  type InputFeatureCollection,
  type KeyedPoint,
  refreshKeyedPoints,
} from "../mod.ts";
import { point, square } from "./helpers.ts";

const PREFIX = "fsq:";

function collection(features: unknown[]): InputFeatureCollection {
  return { type: "FeatureCollection", features } as InputFeatureCollection;
}

function keyed(id: string, coordinates: number[] = [0, 0]): KeyedPoint {
  return point(id, coordinates) as KeyedPoint;
}

function refresh(features: unknown[], points: KeyedPoint[]) {
  return refreshKeyedPoints({
    collections: [collection(features)],
    idPrefix: PREFIX,
    points,
  });
}

test("features the command does not own pass through in file order", () => {
  const { features, staleRemoved } = refresh(
    [square("region"), point("other:1")],
    [keyed("fsq:a")],
  );

  assertEquals(
    features.map(({ id }) => id),
    ["region", "other:1", "fsq:a"],
  );
  assertEquals(staleRemoved, 0);
});

// The whole point of the prefix: last run's points are replaced, not merged,
// so a place that has closed leaves the map.
test("points from an earlier run are replaced and the stale ones counted", () => {
  const { features, staleRemoved } = refresh(
    [point("fsq:kept", [1, 1]), point("fsq:gone", [2, 2]), square("region")],
    [keyed("fsq:kept", [3, 3]), keyed("fsq:new")],
  );

  assertEquals(
    features.map(({ id }) => id),
    ["region", "fsq:kept", "fsq:new"],
  );
  assertEquals((features[1] as KeyedPoint).geometry.coordinates, [3, 3]);
  assertEquals(staleRemoved, 1);
});

// Only points are the command's to replace: a region that happens to be
// named fsq:… is somebody else's feature.
test("a prefixed feature that is not a point is left alone", () => {
  const { features, staleRemoved } = refresh([square("fsq:region")], []);

  assertEquals(
    features.map(({ id }) => id),
    ["fsq:region"],
  );
  assertEquals(staleRemoved, 0);
});

test("a new point clashing with another feature is refused", () => {
  assertThrows(
    () => refresh([square("fsq:region")], [keyed("fsq:region")]),
    CliError,
    'feature id "fsq:region" is already used by a Polygon feature this run does not own',
  );
});

// A Point is no more this command's to replace than a Polygon: only ids
// under the prefix were dropped as the previous run's, so a foreign point
// holding the id must survive — by refusing, not by silent overwrite.
test("a new point clashing with a foreign point is refused too", () => {
  assertThrows(
    () => refresh([point("other:1")], [keyed("other:1")]),
    CliError,
    'feature id "other:1" is already used by a Point feature this run does not own',
  );
});

// Regions overlap, and a place inside two of them is still one place.
test("the same point found twice yields one feature", () => {
  const { features } = refresh([], [keyed("fsq:a"), keyed("fsq:a", [4, 4])]);

  assertEquals(features.length, 1);
  assertEquals((features[0] as KeyedPoint).geometry.coordinates, [4, 4]);
});

test("points are refreshed across every input collection", () => {
  const { features, staleRemoved } = refreshKeyedPoints({
    collections: [
      collection([point("fsq:a"), square("west")]),
      collection([point("fsq:b"), square("east")]),
    ],
    idPrefix: PREFIX,
    points: [keyed("fsq:b")],
  });

  assertEquals(
    features.map(({ id }) => id),
    ["west", "east", "fsq:b"],
  );
  assertEquals(staleRemoved, 1);
});
