import type { GeoJsonProperties } from "geojson";
import { describe, expect, it } from "vitest";
import {
  colorForPointType,
  inkForColor,
  readPointType,
  UNTYPED_POINT_COLOR,
} from "../src/shared/point-type.ts";

const pointColor = (properties: GeoJsonProperties) =>
  colorForPointType(readPointType(properties));

describe("point type colours", () => {
  it("gives a type the same colour whatever else is in the file", () => {
    // Pinned: changing the generator must not repaint existing map files.
    expect(
      ["property", "place", "station", "school"].map(colorForPointType),
    ).toEqual(["#cc28ac", "#9f2bb1", "#1cb0ba", "#c9223b"]);
  });

  it("draws unlabelled points in the neutral colour", () => {
    expect(pointColor({ address: "1 Test Street" })).toBe(UNTYPED_POINT_COLOR);
    expect(pointColor(null)).toBe(UNTYPED_POINT_COLOR);
    expect(pointColor({ type: "  " })).toBe(UNTYPED_POINT_COLOR);
    expect(pointColor({ type: 7 })).toBe(UNTYPED_POINT_COLOR);
  });

  it("takes the label from a trimmed string type only", () => {
    expect(readPointType({ type: " property " })).toBe("property");
    expect(readPointType({ type: "" })).toBeUndefined();
    expect(readPointType({ type: ["property"] })).toBeUndefined();
    expect(readPointType(null)).toBeUndefined();
  });

  it("generates valid colours without wrapping around a short palette", () => {
    const colors = Array.from(
      { length: 64 },
      (_, index) => colorForPointType(`point type ${index}`),
    );
    expect(colors.every((color) => /^#[0-9a-f]{6}$/.test(color))).toBe(true);
    expect(new Set(colors).size).toBeGreaterThan(56);
  });

  it("picks ink a cluster count stays readable in", () => {
    expect(inkForColor("#88ccee")).toBe("#1a1a1a");
    expect(inkForColor("#ddcc77")).toBe("#1a1a1a");
    expect(inkForColor("#332288")).toBe("#ffffff");
    expect(inkForColor(UNTYPED_POINT_COLOR)).toBe("#ffffff");
  });
});
