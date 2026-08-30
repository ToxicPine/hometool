import { describe, expect, it } from "vitest";
import {
  colorForPointType,
  inkForColor,
  POINT_TYPE_COLORS,
  pointColor,
  readPointType,
  UNTYPED_POINT_COLOR,
} from "../src/shared/point-type.ts";

describe("point type colours", () => {
  it("gives a type the same colour whatever else is in the file", () => {
    // Pinned, not derived: a colour that moves when the palette or the hash is
    // edited is a colour that moved for every file already on disk.
    expect(
      ["property", "place", "station", "school"].map(colorForPointType),
    ).toEqual(["#88ccee", "#aa4499", "#44aa99", "#117733"]);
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

  it("stays inside the palette for any label", () => {
    for (const type of ["x", "\u{1f3e0}", "Ünïcödé", "a".repeat(500)]) {
      expect(POINT_TYPE_COLORS).toContain(colorForPointType(type));
    }
  });

  it("picks ink a cluster count stays readable in", () => {
    expect(inkForColor("#88ccee")).toBe("#1a1a1a");
    expect(inkForColor("#ddcc77")).toBe("#1a1a1a");
    expect(inkForColor("#332288")).toBe("#ffffff");
    expect(inkForColor(UNTYPED_POINT_COLOR)).toBe("#ffffff");
  });
});
