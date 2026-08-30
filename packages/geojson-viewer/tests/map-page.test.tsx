// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { markerLabel, pointViewportUrl } from "../src/components/MapPage.tsx";

describe("map markers", () => {
  it("labels a marker the same way for the pointer and for a screen reader", () => {
    expect(markerLabel({
      id: "cluster:4",
      cluster: true,
      pointCount: 12,
      expansionZoom: 14,
      color: "#262626",
    })).toBe("Zoom into cluster of 12 points");
    expect(markerLabel({
      id: "near-a",
      cluster: false,
      type: "station",
      color: "#1cb0ba",
    })).toBe("Open details for this station");
    // The untyped bucket has no kind to name.
    expect(markerLabel({
      id: "far",
      cluster: false,
      type: "",
      color: "#262626",
    })).toBe("Open point details");
  });
});

describe("viewport requests", () => {
  it("asks for what is on screen, minus the types the legend hides", () => {
    expect(pointViewportUrl([-0.2, 51.4, 0.1, 51.6], 12, new Set()))
      .toBe("/api/points?west=-0.2&south=51.4&east=0.1&north=51.6&zoom=12");
  });

  it("repeats hide for each hidden type, the untyped bucket included", () => {
    const url = pointViewportUrl(
      [-0.2, 51.4, 0.1, 51.6],
      12,
      new Set(["station", ""]),
    );

    expect([...new URL(url, "http://localhost").searchParams.getAll("hide")])
      .toEqual(["station", ""]);
  });
});
