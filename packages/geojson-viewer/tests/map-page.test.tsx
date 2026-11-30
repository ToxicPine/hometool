// @vitest-environment jsdom

import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  describeFailure,
  MapPage,
  markerLabel,
  pointViewportUrl,
  reduceActiveMapState,
} from "../src/components/MapPage.tsx";
import type { MapBootstrap } from "../src/shared/types.ts";

// Just enough Leaflet for MapPage's lifecycle: layers remember their data,
// markers remember their handlers, and nothing draws. addData runs the same
// pointToLayer/onEachFeature contract the real library does, so the click
// handlers under test are the production ones.
vi.mock("leaflet", () => {
  interface FakeMarker {
    handlers: Map<string, () => void>;
    on: (event: string, handler: () => void) => void;
    getElement: () => null;
  }
  const markers: FakeMarker[] = [];
  const geoJSONLayers: Array<{
    clearLayers: () => void;
    cleared: number;
    added: unknown[];
  }> = [];
  const divIcons: unknown[] = [];
  const canvas = vi.fn(() => ({ _fillStroke: () => {} }));
  const chain = { addTo: () => chain, removeFrom: () => chain };
  return {
    __markers: markers,
    __geoJSONLayers: geoJSONLayers,
    __divIcons: divIcons,
    __canvas: canvas,
    latLngBounds: () => ({ getCenter: () => [51.5, -0.1] }),
    point: () => ({}),
    canvas,
    map: () => ({
      createPane: () => ({ style: {} }),
      getBoundsZoom: () => 10,
      setView: () => {},
      setMinZoom: () => {},
      attributionControl: { setPrefix: () => {} },
      on: () => {},
      getBounds: () => ({
        getWest: () => -0.2,
        getSouth: () => 51.4,
        getEast: () => 0.1,
        getNorth: () => 51.6,
      }),
      getZoom: () => 12,
      hasLayer: () => false,
      addLayer: () => {},
      remove: () => {},
    }),
    control: { zoom: () => chain },
    tileLayer: () => chain,
    divIcon: (options: unknown) => {
      divIcons.push(options);
      return options;
    },
    marker: (): FakeMarker => {
      const marker: FakeMarker = {
        handlers: new Map(),
        on(event, handler) {
          this.handlers.set(event, handler);
        },
        getElement: () => null,
      };
      markers.push(marker);
      return marker;
    },
    geoJSON: (
      _data: unknown,
      options?: {
        pointToLayer?: (feature: unknown, position: unknown) => unknown;
      },
    ) => {
      const layer = {
        cleared: 0,
        added: [] as unknown[],
        addTo() {
          return layer;
        },
        removeFrom() {
          return layer;
        },
        clearLayers() {
          layer.cleared++;
        },
        addData(collection: {
          features: Array<{ geometry: { coordinates: unknown } }>;
        }) {
          layer.added.push(collection);
          for (const feature of collection.features) {
            options?.pointToLayer?.(feature, feature.geometry.coordinates);
          }
        },
        setStyle() {},
      };
      geoJSONLayers.push(layer);
      return layer;
    },
  };
});

const leafletMock = (await import("leaflet")) as unknown as {
  __markers: Array<{ handlers: Map<string, () => void> }>;
  __geoJSONLayers: Array<{ cleared: number; added: unknown[] }>;
  __divIcons: unknown[];
  __canvas: ReturnType<typeof vi.fn>;
};

const BOOTSTRAP: MapBootstrap = {
  bounds: [-0.51, 51.28, 0.33, 51.7],
  polygons: [],
  pointTypes: [{ label: "station", color: "#1cb0ba", count: 1 }],
};

const VIEWPORT_PAYLOAD = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      id: "near-a",
      geometry: { type: "Point", coordinates: [-0.1, 51.5] },
      properties: {
        id: "near-a",
        cluster: false,
        type: "station",
        color: "#1cb0ba",
      },
    },
  ],
};

const DETAIL_PAYLOAD = {
  id: "near-a",
  sourceFeatureId: "near-a",
  coordinates: [-0.1, 51.5],
  properties: { address: "1 Test Street" },
};

describe("map/view ownership", () => {
  it("resets a replacement map to Normal and ignores stale map actions", () => {
    const firstMap = { id: "first" };
    const secondMap = { id: "second" };
    const nextBootstrap = { ...BOOTSTRAP };
    let state = reduceActiveMapState(null, {
      type: "initialize",
      bootstrap: BOOTSTRAP,
      map: firstMap,
    });
    state = reduceActiveMapState(state, {
      type: "select-view",
      map: firstMap,
      viewId: "religion--muslim",
    });
    expect(state?.viewId).toBe("religion--muslim");

    state = reduceActiveMapState(state, {
      type: "initialize",
      bootstrap: nextBootstrap,
      map: secondMap,
    });
    expect(state).toMatchObject({
      bootstrap: nextBootstrap,
      map: secondMap,
      viewId: "normal",
    });

    const replacement = state;
    state = reduceActiveMapState(state, {
      type: "select-view",
      map: firstMap,
      viewId: "religion--christian",
    });
    state = reduceActiveMapState(state, { type: "dispose", map: firstMap });
    expect(state).toBe(replacement);
  });
});

function clickOnlyMarker() {
  const marker = leafletMock.__markers.at(-1);
  expect(marker).toBeDefined();
  act(() => marker?.handlers.get("click")?.());
}

describe("map lifecycle", () => {
  beforeEach(() => {
    leafletMock.__markers.length = 0;
    leafletMock.__geoJSONLayers.length = 0;
    leafletMock.__divIcons.length = 0;
    leafletMock.__canvas.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the markers it has when a viewport payload is malformed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          Response.json({
            type: "FeatureCollection",
            features: [{ bogus: true }],
          }),
        ),
      ),
    );

    render(<MapPage bootstrap={BOOTSTRAP} />);

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "the server's point payload does not match what this viewer expects",
      ),
    );
    for (const layer of leafletMock.__geoJSONLayers) {
      expect(layer.cleared).toBe(0);
    }
  });

  it("leaves individual marker icons empty instead of rendering undefined", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(Response.json(VIEWPORT_PAYLOAD))),
    );

    render(<MapPage bootstrap={BOOTSTRAP} />);

    await waitFor(() => expect(leafletMock.__markers.length).toBe(1));
    expect(leafletMock.__divIcons.at(-1)).not.toHaveProperty("html");
  });

  it("does not initialize CrystalRoof's private renderer when it is unconfigured", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(Response.json(VIEWPORT_PAYLOAD))),
    );

    render(<MapPage bootstrap={BOOTSTRAP} />);

    await waitFor(() => expect(leafletMock.__markers.length).toBe(1));
    expect(leafletMock.__canvas).not.toHaveBeenCalled();
  });

  it("clears a failed selection so clicking the marker again retries", async () => {
    const detailResponses = [
      new Response(JSON.stringify({ error: "boom" }), { status: 500 }),
      Response.json(DETAIL_PAYLOAD),
    ];
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/points/")) {
        return Promise.resolve(
          detailResponses.shift() ??
            new Response("", {
              status: 404,
            }),
        );
      }
      return Promise.resolve(Response.json(VIEWPORT_PAYLOAD));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MapPage bootstrap={BOOTSTRAP} />);
    await waitFor(() => expect(leafletMock.__markers.length).toBe(1));

    clickOnlyMarker();
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "point detail request failed (500): boom",
      ),
    );

    // Without the id cleared on failure this second click would be a no-op:
    // same id, no state change, no new request.
    clickOnlyMarker();
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Point details open"),
    );
    const detailRequests = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes("/api/points/"),
    );
    expect(detailRequests.length).toBe(2);
  });

  it("lets an abort during the error body escape as an abort", async () => {
    const response = {
      status: 502,
      json: () => Promise.reject(new DOMException("aborted", "AbortError")),
    } as unknown as Response;
    await expect(
      describeFailure(response, "point request failed"),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("map markers", () => {
  it("labels a marker the same way for the pointer and for a screen reader", () => {
    expect(
      markerLabel({
        id: "cluster:4",
        cluster: true,
        pointCount: 12,
        expansionZoom: 14,
        color: "#262626",
      }),
    ).toBe("Zoom into cluster of 12 points");
    expect(
      markerLabel({
        id: "near-a",
        cluster: false,
        type: "station",
        color: "#1cb0ba",
      }),
    ).toBe("Open details for this station");
    // The untyped bucket has no kind to name.
    expect(
      markerLabel({
        id: "far",
        cluster: false,
        type: "",
        color: "#262626",
      }),
    ).toBe("Open point details");
  });
});

describe("viewport requests", () => {
  it("asks for what is on screen, minus the types the legend hides", () => {
    expect(pointViewportUrl([-0.2, 51.4, 0.1, 51.6], 12, new Set())).toBe(
      "/api/points?west=-0.2&south=51.4&east=0.1&north=51.6&zoom=12",
    );
  });

  it("repeats hide for each hidden type, the untyped bucket included", () => {
    const url = pointViewportUrl(
      [-0.2, 51.4, 0.1, 51.6],
      12,
      new Set(["station", ""]),
    );

    expect([
      ...new URL(url, "http://localhost").searchParams.getAll("hide"),
    ]).toEqual(["station", ""]);
  });
});
