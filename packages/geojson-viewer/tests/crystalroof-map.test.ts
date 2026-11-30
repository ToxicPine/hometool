// @vitest-environment jsdom

import type { Map as LeafletMap } from "leaflet";
import { describe, expect, it, vi } from "vitest";
import {
  addMapViewLayers,
  createCrystalRoofRasterStack,
  createInnerBoundaryRenderer,
  createOutsideMaskLayer,
  CRYSTAL_ROOF_LABEL_PANE,
  outsideMaskGeometry,
} from "../src/components/crystalroof-map.ts";
import type { CrystalRoofDatasetSummary } from "../src/shared/crystalroof.ts";
import type { PolygonSummary } from "../src/shared/types.ts";

type Handler = (...arguments_: unknown[]) => void;

class FakeMap {
  readonly layers = new Set<FakeLayer>();
  readonly operations: string[] = [];

  add(layer: FakeLayer): void {
    if (this.layers.has(layer)) return;
    this.layers.add(layer);
    this.operations.push(`add:${layer.name}`);
  }

  remove(layer: FakeLayer): void {
    if (!this.layers.delete(layer)) return;
    this.operations.push(`remove:${layer.name}`);
  }

  hasLayer(layer: FakeLayer): boolean {
    return this.layers.has(layer);
  }
}

class FakeLayer {
  readonly handlers = new Map<
    string,
    Array<{ handler: Handler; once: boolean }>
  >();
  #loading = false;

  constructor(
    readonly name: string,
    readonly options: Record<string, unknown>,
  ) {}

  addTo(map: FakeMap): this {
    if (!map.hasLayer(this)) this.#loading = true;
    map.add(this);
    return this;
  }

  removeFrom(map: FakeMap): this {
    map.remove(this);
    return this;
  }

  on(event: string, handler: Handler): this {
    this.handlers.set(event, [
      ...(this.handlers.get(event) ?? []),
      { handler, once: false },
    ]);
    return this;
  }

  once(event: string, handler: Handler): this {
    this.handlers.set(event, [
      ...(this.handlers.get(event) ?? []),
      { handler, once: true },
    ]);
    return this;
  }

  off(event: string, handler: Handler): this {
    this.handlers.set(
      event,
      (this.handlers.get(event) ?? []).filter(
        (entry) => entry.handler !== handler,
      ),
    );
    return this;
  }

  emit(event: string, ...arguments_: unknown[]): void {
    if (event === "load") this.#loading = false;
    const entries = [...(this.handlers.get(event) ?? [])];
    this.handlers.set(
      event,
      entries.filter(({ once }) => !once),
    );
    for (const { handler } of entries) handler(...arguments_);
  }

  isLoading(): boolean {
    return this.#loading;
  }

  getTileUrl({ z, x, y }: { z: number; x: number; y: number }): string {
    return `/tiles/${this.name}/${z}/${x}/${y}`;
  }
}

function fakeLeaflet(map: FakeMap) {
  const layers = new Map<string, FakeLayer>();
  const makeLayer = (name: string, options: Record<string, unknown>) => {
    const layer = new FakeLayer(name, options);
    layers.set(name, layer);
    return layer;
  };
  class FakeTileLayer extends FakeLayer {
    constructor(url: string, options: Record<string, unknown>) {
      const name = /tiles\/([^/]+)\//.exec(url)?.[1] ?? url;
      super(name, options);
      layers.set(name, this);
    }
  }
  class FakeGridLayer extends FakeLayer {
    constructor(options: Record<string, unknown>) {
      super("loading", options);
      layers.set(this.name, this);
    }
  }
  return {
    layers,
    leaflet: {
      TileLayer: FakeTileLayer,
      GridLayer: FakeGridLayer,
      tileLayer(url: string, options: Record<string, unknown>) {
        const name = url.includes("openstreetmap.org")
          ? "normal"
          : (/tiles\/([^/]+)\//.exec(url)?.[1] ?? url);
        return makeLayer(name, options);
      },
      gridLayer(options: Record<string, unknown>) {
        return makeLayer("loading", options);
      },
      Control: {
        extend(definition: { onAdd: () => HTMLElement }) {
          return class {
            addTo() {
              definition.onAdd();
              return this;
            }
          };
        },
      },
      DomUtil: {
        create(tag: string, className: string, parent?: HTMLElement) {
          const element = document.createElement(tag);
          element.className = className;
          parent?.append(element);
          return element;
        },
      },
      DomEvent: {
        disableClickPropagation() {},
        disableScrollPropagation() {},
      },
    } as unknown as typeof import("leaflet"),
    map: map as unknown as LeafletMap,
  };
}

const DATASETS = [
  {
    id: "religion",
    label: "Religion",
    group: "Demographics",
    base: "grey",
    metrics: [
      { id: "religion--christian", label: "Christian" },
      { id: "religion--muslim", label: "Muslim" },
    ],
  },
  {
    id: "noise",
    label: "Noise",
    group: "Noise",
    base: "full",
    metrics: [{ id: "noise--road", label: "Road noise" }],
  },
] as const satisfies readonly CrystalRoofDatasetSummary[];

describe("CrystalRoof raster stack", () => {
  it("composes base, translucent theme, and fully separate place labels", () => {
    const fakeMap = new FakeMap();
    const { leaflet, map, layers } = fakeLeaflet(fakeMap);
    const onViewChange = vi.fn((view: string) => {
      fakeMap.operations.push(`view:${view}`);
    });
    const stack = createCrystalRoofRasterStack(
      leaflet,
      map,
      DATASETS,
      onViewChange,
      vi.fn(),
    );

    stack.showMetric("religion--christian");

    expect(fakeMap.operations).toEqual([
      "view:religion--christian",
      "add:loading",
      "add:base-grey",
      "add:labels",
      "add:religion--christian",
    ]);
    expect(layers.get("religion--christian")?.options.opacity).toBe(0.78);
    expect(layers.get("labels")?.options.pane).toBe(CRYSTAL_ROOF_LABEL_PANE);
    expect(layers.get("labels")?.options).not.toHaveProperty("opacity");

    layers.get("religion--christian")?.emit("load");
    expect(fakeMap.layers.has(layers.get("loading")!)).toBe(true);
    layers.get("base-grey")?.emit("load");
    expect(fakeMap.layers.has(layers.get("loading")!)).toBe(true);
    layers.get("labels")?.emit("load");
    expect(fakeMap.operations.at(-1)).toBe("remove:loading");
  });

  it("cannot let a superseded load event dismiss the next stand-in", () => {
    const fakeMap = new FakeMap();
    const { leaflet, map, layers } = fakeLeaflet(fakeMap);
    const stack = createCrystalRoofRasterStack(
      leaflet,
      map,
      DATASETS,
      vi.fn(),
      vi.fn(),
    );

    stack.showMetric("religion--christian");
    stack.showMetric("religion--muslim");
    layers.get("religion--christian")?.emit("load");
    expect(fakeMap.layers.has(layers.get("loading")!)).toBe(true);

    layers.get("religion--muslim")?.emit("load");
    expect(fakeMap.layers.has(layers.get("loading")!)).toBe(true);
    layers.get("base-grey")?.emit("load");
    expect(fakeMap.layers.has(layers.get("loading")!)).toBe(true);
    layers.get("labels")?.emit("load");
    expect(fakeMap.layers.has(layers.get("loading")!)).toBe(false);
  });

  it("changes base only when needed and removes every CrystalRoof layer for Normal", () => {
    const fakeMap = new FakeMap();
    const { leaflet, map, layers } = fakeLeaflet(fakeMap);
    const stack = createCrystalRoofRasterStack(
      leaflet,
      map,
      DATASETS,
      (view) => fakeMap.operations.push(`view:${view}`),
      vi.fn(),
    );
    stack.showMetric("religion--christian");
    layers.get("base-grey")?.emit("load");
    layers.get("labels")?.emit("load");
    layers.get("religion--christian")?.emit("load");
    fakeMap.operations.length = 0;

    stack.showMetric("noise--road");
    expect(fakeMap.operations.slice(0, 5)).toEqual([
      "view:noise--road",
      "remove:religion--christian",
      "add:loading",
      "remove:base-grey",
      "add:base-full",
    ]);
    layers.get("noise--road")?.emit("load");
    expect(fakeMap.layers.has(layers.get("loading")!)).toBe(true);
    layers.get("base-full")?.emit("load");
    expect(fakeMap.layers.has(layers.get("loading")!)).toBe(false);
    fakeMap.operations.length = 0;
    stack.showNormal();
    expect(fakeMap.operations[0]).toBe("view:normal");
    expect(fakeMap.layers.has(layers.get("base-full")!)).toBe(false);
    expect(fakeMap.layers.has(layers.get("labels")!)).toBe(false);
    expect(fakeMap.layers.has(layers.get("noise--road")!)).toBe(false);
  });

  it("keeps the permanently warm normal base available through zoom 19", () => {
    const fakeMap = new FakeMap();
    const { leaflet, map, layers } = fakeLeaflet(fakeMap);
    addMapViewLayers(leaflet, map, DATASETS, vi.fn(), vi.fn());
    expect(layers.get("normal")?.options).toMatchObject({
      maxNativeZoom: 19,
      maxZoom: 19,
    });
  });
});

describe("CrystalRoof inner boundary renderer", () => {
  it("clips one solid white and one dashed colour stroke to the same path", () => {
    const renderer: {
      _fillStroke: (
        context: CanvasRenderingContext2D,
        layer: { options: { [key: string]: unknown } },
      ) => void;
    } = {
      _fillStroke: () => {},
    };
    const leaflet = {
      canvas: () => renderer,
    } as unknown as typeof import("leaflet");
    createInnerBoundaryRenderer(leaflet);
    const context = {
      save: vi.fn(),
      clip: vi.fn(),
      setLineDash: vi.fn(),
      stroke: vi.fn(),
      restore: vi.fn(),
      lineWidth: 0,
      lineCap: "butt",
      lineJoin: "bevel",
      lineDashOffset: 0,
      globalAlpha: 1,
      strokeStyle: "",
    } as unknown as CanvasRenderingContext2D;

    renderer._fillStroke(context, {
      options: {
        weight: 6,
        opacity: 1,
        color: "#00aa66",
        lineCap: "butt",
        lineJoin: "bevel",
      },
    });

    expect(context.clip).toHaveBeenCalledWith("evenodd");
    expect(context.setLineDash).toHaveBeenNthCalledWith(1, []);
    expect(context.setLineDash).toHaveBeenNthCalledWith(2, [10, 10]);
    expect(context.stroke).toHaveBeenCalledTimes(2);
    expect(context.restore).toHaveBeenCalledOnce();
  });
});

describe("CrystalRoof outside mask geometry", () => {
  const polygon: PolygonSummary = {
    id: "selected",
    label: "Selected",
    color: "#ff0000",
    properties: null,
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [2, 2],
          [8, 2],
          [8, 8],
          [2, 8],
          [2, 2],
        ],
      ],
    },
  };

  it("cuts an enabled polygon out as a hole", () => {
    const geometry = outsideMaskGeometry([polygon], new Set());
    expect(geometry.coordinates).toHaveLength(1);
    expect(geometry.coordinates[0]).toHaveLength(2);
  });

  it("covers the entire bound when every polygon is hidden", () => {
    const geometry = outsideMaskGeometry([polygon], new Set(["selected"]));
    expect(geometry.coordinates).toEqual([
      [
        [
          [-180, -85.0511287798066],
          [180, -85.0511287798066],
          [180, 85.0511287798066],
          [-180, 85.0511287798066],
          [-180, -85.0511287798066],
        ],
      ],
    ]);
  });

  it("updates one stable SVG renderer instead of accumulating map layers", () => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const layer = {
      addTo() {
        return layer;
      },
      clearLayers: vi.fn(),
      addData: vi.fn(),
    };
    const svgRenderer = {};
    const leaflet = {
      svg: vi.fn(() => svgRenderer),
      geoJSON: vi.fn(() => layer),
    } as unknown as typeof import("leaflet");
    const map = {
      getPane: () => ({ querySelector: () => svg }),
    } as unknown as LeafletMap;
    const mask = createOutsideMaskLayer(leaflet, map);
    const geometry = outsideMaskGeometry([polygon], new Set());

    mask.show(geometry);
    mask.hide();
    mask.show(geometry);

    expect(leaflet.svg).toHaveBeenCalledOnce();
    expect(leaflet.geoJSON).toHaveBeenCalledOnce();
    expect(layer.clearLayers).toHaveBeenCalledTimes(3);
    expect(layer.addData).toHaveBeenCalledTimes(2);
    expect(svg.querySelectorAll("#crystalroof-checkerboard")).toHaveLength(1);
  });
});
