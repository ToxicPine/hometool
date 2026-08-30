// @vitest-environment jsdom

import "@testing-library/dom";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";
import { createFeatureStore } from "../server/geojson.server.ts";
import { TEST_COLLECTION } from "../test-fixtures.ts";
import { Legend } from "./Legend.tsx";
import { PointDialog } from "./PointDialog.tsx";
import { ToastRegion } from "./ToastRegion.tsx";

describe("essential accessible interactions", () => {
  it("keeps points out of the legend and discloses raw polygon properties", async () => {
    const user = userEvent.setup();
    const onTogglePolygon = vi.fn();
    const bootstrap =
      createFeatureStore(TEST_COLLECTION, "fixture.geojson").bootstrap;
    render(
      <Legend
        bootstrap={bootstrap}
        hiddenPolygonIds={new Set()}
        onTogglePolygon={onTogglePolygon}
      />,
    );

    expect(screen.getByRole("complementary", { name: "Map legend" }))
      .toBeTruthy();
    expect(screen.queryByText("fixture.geojson")).toBeNull();
    expect(screen.queryByText(/points/)).toBeNull();
    expect(screen.queryByText("1 Test Street")).toBeNull();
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

  it("renders client errors as minimal text-only toasts", async () => {
    render(<ToastRegion />);
    act(() => {
      toast.error("Could not load points", { id: "test-error" });
    });

    const message = await screen.findByText("Could not load points");
    const toastElement = message.closest("[data-sonner-toast]");
    expect(toastElement?.classList.contains("map-toast--error")).toBe(true);
    expect(toastElement?.querySelector("[data-icon]")).toBeNull();
    expect(toastElement?.querySelector("button")).toBeNull();

    act(() => toast.dismiss("test-error"));
  });
});
