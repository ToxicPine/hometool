import { describe, expect, it } from "vitest";
import {
  containsCoordinate,
  intersectBounds,
  LONDON_BOUNDS,
} from "../src/shared/london.ts";

describe("London bounds", () => {
  it("contains central London but excludes other cities", () => {
    expect(containsCoordinate(LONDON_BOUNDS, [-0.1276, 51.5072])).toBe(true);
    expect(containsCoordinate(LONDON_BOUNDS, [-1.8904, 52.4862])).toBe(false);
  });

  it("clips a viewport to London and rejects a non-overlapping viewport", () => {
    expect(intersectBounds([-1, 51, 0, 52], LONDON_BOUNDS)).toEqual([
      LONDON_BOUNDS[0],
      LONDON_BOUNDS[1],
      0,
      LONDON_BOUNDS[3],
    ]);
    expect(intersectBounds([-5, 55, -4, 56], LONDON_BOUNDS)).toBeNull();
  });
});
