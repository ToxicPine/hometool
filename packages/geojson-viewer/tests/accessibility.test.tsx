// @vitest-environment jsdom

import "@testing-library/dom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Legend } from "../src/components/Legend.tsx";
import { PointDialog } from "../src/components/PointDialog.tsx";
import { createFeatureStore } from "../src/server/geojson.server.ts";
import { TEST_COLLECTION } from "./fixtures.ts";

const bootstrapOf = (sourceName = "fixture.geojson") =>
  createFeatureStore(TEST_COLLECTION, sourceName).bootstrap;

describe("essential accessible interactions", () => {
  it("separates areas from point collections and discloses polygon properties", async () => {
    const user = userEvent.setup();
    const onTogglePolygon = vi.fn();
    render(
      <Legend
        bootstrap={bootstrapOf()}
        hiddenPolygonIds={new Set()}
        hiddenPointTypes={new Set()}
        onTogglePolygon={onTogglePolygon}
        onTogglePointType={vi.fn()}
      />,
    );

    expect(screen.getByRole("complementary", { name: "Map legend" }))
      .toBeTruthy();
    expect(screen.getByRole("heading", { name: "Areas" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Points" })).toBeTruthy();
    // The legend names kinds of thing, never the things themselves.
    expect(screen.queryByText("1 Test Street")).toBeNull();
    expect(screen.queryByText("near-a")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Camden test area" }));
    expect(screen.getByLabelText("Camden test area properties").textContent)
      .toContain(
        '"borough": "Camden"',
      );
    await user.click(
      screen.getByRole("button", { name: "Hide Camden test area" }),
    );
    expect(onTogglePolygon).toHaveBeenCalledWith("camden");
  });

  it("names every kind of point in the legend, untyped ones included", async () => {
    const user = userEvent.setup();
    const onTogglePointType = vi.fn();
    render(
      <Legend
        bootstrap={bootstrapOf()}
        hiddenPolygonIds={new Set()}
        hiddenPointTypes={new Set(["station"])}
        onTogglePolygon={vi.fn()}
        onTogglePointType={onTogglePointType}
      />,
    );

    const rows = screen.getAllByRole("button", { name: /points \(1\)$/ });
    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
      "Hide property points (1)",
      "Show station points (1)",
      "Hide Untyped points (1)",
    ]);
    expect(rows[1].getAttribute("aria-pressed")).toBe("false");
    await user.click(rows[2]);
    expect(onTogglePointType).toHaveBeenCalledWith("");
  });

  it("accounts for the whole file, including what the map cannot show", () => {
    const bootstrap = bootstrapOf();
    render(
      <Legend
        bootstrap={{
          ...bootstrap,
          summary: {
            ...bootstrap.summary,
            outOfBoundsPointCount: 2,
            ignoredGeometryCount: 1,
          },
        }}
        hiddenPolygonIds={new Set()}
        hiddenPointTypes={new Set()}
        onTogglePolygon={vi.fn()}
        onTogglePointType={vi.fn()}
      />,
    );

    expect(screen.getByText("fixture.geojson")).toBeTruthy();
    expect(screen.getByText("4 features · 1 area · 3 points")).toBeTruthy();
    expect(screen.getByText("not shown: 2 outside London, 1 unsupported"))
      .toBeTruthy();
  });

  it("opens point metadata as a labelled dialog and restores focus on close", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const returnFocus = document.createElement("button");
    document.body.append(returnFocus);
    const point = createFeatureStore(TEST_COLLECTION).pointDetails.get(
      "near-a",
    )!;
    const view = render(
      <PointDialog point={point} returnFocus={returnFocus} onClose={onClose} />,
    );

    expect(await screen.findByRole("dialog", { name: "near-a" })).toBeTruthy();
    // A point that is its own feature has no second id worth showing.
    expect(screen.queryByText(/from feature/)).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Properties" }).nextElementSibling
        ?.textContent,
    )
      .toContain('"address": "1 Test Street"');
    await user.click(
      screen.getByRole("button", { name: "Close point details" }),
    );
    expect(onClose).toHaveBeenCalledOnce();
    view.rerender(
      <PointDialog point={null} returnFocus={returnFocus} onClose={onClose} />,
    );
    await Promise.resolve();
    expect(document.activeElement).toBe(returnFocus);
  });

  it("says which feature a numbered MultiPoint coordinate came from", () => {
    const point = createFeatureStore({
      type: "FeatureCollection",
      features: [{
        type: "Feature",
        id: "pair",
        properties: null,
        geometry: {
          type: "MultiPoint",
          coordinates: [[-0.1, 51.5], [-0.11, 51.51]],
        },
      }],
    }).pointDetails.get("pair:point:2")!;

    render(
      <PointDialog point={point} returnFocus={null} onClose={vi.fn()} />,
    );

    expect(screen.getByRole("dialog", { name: "pair:point:2" })).toBeTruthy();
    expect(screen.getByText("from feature pair")).toBeTruthy();
  });
});
