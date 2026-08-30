// @vitest-environment jsdom

import "@testing-library/dom";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Legend } from "../src/components/Legend.tsx";
import { PointDialog } from "../src/components/PointDialog.tsx";
import { createFeatureStore } from "../src/server/geojson.server.ts";
import { TEST_COLLECTION } from "./fixtures.ts";

describe("essential accessible interactions", () => {
  it("separates areas from point collections and discloses polygon properties", async () => {
    const user = userEvent.setup();
    const onTogglePolygon = vi.fn();
    const bootstrap =
      createFeatureStore(TEST_COLLECTION, "fixture.geojson").bootstrap;
    render(
      <Legend
        bootstrap={bootstrap}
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
    expect(screen.queryByText("fixture.geojson")).toBeNull();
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
    const bootstrap =
      createFeatureStore(TEST_COLLECTION, "fixture.geojson").bootstrap;
    // Rendered into its own container: this suite has no auto-cleanup, so the
    // earlier legend is still in the document.
    const view = render(
      <Legend
        bootstrap={bootstrap}
        hiddenPolygonIds={new Set()}
        hiddenPointTypes={new Set(["station"])}
        onTogglePolygon={vi.fn()}
        onTogglePointType={onTogglePointType}
      />,
    );

    const rows = within(view.container).getAllByRole("button", {
      name: /points \(1\)$/,
    });
    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
      "Hide property points (1)",
      "Show station points (1)",
      "Hide Untyped points (1)",
    ]);
    expect(rows[1].getAttribute("aria-pressed")).toBe("false");
    await user.click(rows[2]);
    expect(onTogglePointType).toHaveBeenCalledWith("");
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
    expect(screen.queryByText("Point feature")).toBeNull();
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
});
