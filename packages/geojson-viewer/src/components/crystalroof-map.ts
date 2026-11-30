import type {
  Feature,
  MultiPolygon as GeoJsonMultiPolygon,
  Polygon as GeoJsonPolygon,
  Position,
} from "geojson";
import type {
  Canvas as LeafletCanvas,
  Coords,
  DoneCallback,
  GeoJSONOptions,
  Map as LeafletMap,
  PathOptions,
  TileEvent,
  TileLayer,
  TileLayerOptions,
} from "leaflet";
import polygonClipping, {
  type MultiPolygon as ClippingMultiPolygon,
  type Pair as ClippingPair,
  type Polygon as ClippingPolygon,
} from "polygon-clipping";
import type {
  CrystalRoofBase,
  CrystalRoofDatasetSummary,
  CrystalRoofMetricId,
  CrystalRoofMetricSummary,
  MapViewId,
} from "../shared/crystalroof.ts";
import type { PolygonSummary } from "../shared/types.ts";

type Leaflet = typeof import("leaflet");

export const CRYSTAL_ROOF_BOUNDARY_PANE = "crystalroof-boundaries";
export const CRYSTAL_ROOF_LABEL_PANE = "crystalroof-labels";
export const CRYSTAL_ROOF_MASK_PANE = "crystalroof-mask";

const CHECKERBOARD_PATTERN_ID = "crystalroof-checkerboard";
const NORMAL_TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const MAP_VIEW_OPTION_LENGTH = 28;

interface CanvasPathLayer {
  options: PathOptions;
}

interface InnerBoundaryCanvas extends LeafletCanvas {
  _fillStroke(context: CanvasRenderingContext2D, layer: CanvasPathLayer): void;
}

type ClippingGeometry = ClippingPolygon | ClippingMultiPolygon;

function isInnerBoundaryCanvas(
  renderer: LeafletCanvas,
): renderer is InnerBoundaryCanvas {
  return (
    "_fillStroke" in renderer && typeof renderer._fillStroke === "function"
  );
}

export function createCrystalRoofPanes(map: LeafletMap): void {
  const boundaryPane = map.createPane(CRYSTAL_ROOF_BOUNDARY_PANE);
  boundaryPane.style.zIndex = "710";
  boundaryPane.style.pointerEvents = "none";
  const labelPane = map.createPane(CRYSTAL_ROOF_LABEL_PANE);
  // Labels remain readable over both the selected-area raster and the
  // checkerboard outside it. Property points use the still-higher point pane.
  labelPane.style.zIndex = "850";
  labelPane.style.pointerEvents = "none";
  const maskPane = map.createPane(CRYSTAL_ROOF_MASK_PANE);
  maskPane.style.zIndex = "800";
  maskPane.style.pointerEvents = "none";
}

/** Leaflet has already built the polygon's exact canvas path when this hook
 * runs. Clipping both strokes to it produces a genuinely inward-facing edge
 * without separately projected or zoom-sensitive offset geometry. */
export function createInnerBoundaryRenderer(leaflet: Leaflet): LeafletCanvas {
  const renderer = leaflet.canvas({
    pane: CRYSTAL_ROOF_BOUNDARY_PANE,
    padding: 1,
  });
  if (!isInnerBoundaryCanvas(renderer)) {
    throw new Error("Leaflet Canvas renderer does not expose _fillStroke");
  }
  renderer._fillStroke = (context, layer) => {
    const { options } = layer;
    const weight = options.weight ?? 3;
    if (options.stroke === false || weight === 0) return;

    context.save();
    context.clip(options.fillRule === "nonzero" ? "nonzero" : "evenodd");
    context.lineWidth = weight;
    context.lineCap =
      options.lineCap === "butt" || options.lineCap === "square"
        ? options.lineCap
        : "round";
    context.lineJoin =
      options.lineJoin === "bevel" || options.lineJoin === "miter"
        ? options.lineJoin
        : "round";

    context.setLineDash([]);
    context.globalAlpha = 0.75;
    context.strokeStyle = "#ffffff";
    context.stroke();

    context.setLineDash([10, 10]);
    context.lineDashOffset = 0;
    context.globalAlpha = options.opacity ?? 1;
    context.strokeStyle = options.color ?? "#3388ff";
    context.stroke();
    context.restore();
  };
  return renderer;
}

/** The complete renderable Web Mercator surface minus the union of every
 * polygon enabled in the legend. Covering the projection, rather than only
 * London's bounds, also masks the spare viewport around London at min zoom. */
function clippingPair(position: Position): ClippingPair {
  const [longitude, latitude] = position;
  if (longitude === undefined || latitude === undefined) {
    throw new Error("polygon position does not contain two coordinates");
  }
  return [longitude, latitude];
}

function clippingPolygon(
  coordinates: GeoJsonPolygon["coordinates"],
): ClippingPolygon {
  return coordinates.map((ring) => ring.map(clippingPair));
}

function clippingGeometry(
  geometry: GeoJsonPolygon | GeoJsonMultiPolygon,
): ClippingGeometry {
  return geometry.type === "Polygon"
    ? clippingPolygon(geometry.coordinates)
    : geometry.coordinates.map(clippingPolygon);
}

export function outsideMaskGeometry(
  polygons: readonly PolygonSummary[],
  hiddenPolygonIds: ReadonlySet<string>,
): GeoJsonMultiPolygon {
  const webMercatorLatitudeLimit = 85.051_128_779_806_6;
  const world: ClippingPolygon = [
    [
      [-180, -webMercatorLatitudeLimit],
      [180, -webMercatorLatitudeLimit],
      [180, webMercatorLatitudeLimit],
      [-180, webMercatorLatitudeLimit],
      [-180, -webMercatorLatitudeLimit],
    ],
  ];
  const visible = polygons
    .filter((polygon) => !hiddenPolygonIds.has(polygon.id))
    .map((polygon) => clippingGeometry(polygon.geometry));
  const coordinates =
    visible.length === 0
      ? [world]
      : polygonClipping.difference(world, ...visible);
  return {
    type: "MultiPolygon",
    coordinates,
  };
}

function appendCheckerboardPattern(svg: SVGSVGElement): void {
  if (svg.querySelector(`#${CHECKERBOARD_PATTERN_ID}`) !== null) return;
  const namespace = "http://www.w3.org/2000/svg";
  const definitions = document.createElementNS(namespace, "defs");
  const pattern = document.createElementNS(namespace, "pattern");
  pattern.id = CHECKERBOARD_PATTERN_ID;
  pattern.setAttribute("width", "20");
  pattern.setAttribute("height", "20");
  pattern.setAttribute("patternUnits", "userSpaceOnUse");
  const background = document.createElementNS(namespace, "rect");
  background.setAttribute("width", "20");
  background.setAttribute("height", "20");
  background.setAttribute("fill", "#f1f1f1");
  const first = document.createElementNS(namespace, "rect");
  first.setAttribute("width", "10");
  first.setAttribute("height", "10");
  first.setAttribute("fill", "#d6d6d6");
  const second = document.createElementNS(namespace, "rect");
  second.setAttribute("x", "10");
  second.setAttribute("y", "10");
  second.setAttribute("width", "10");
  second.setAttribute("height", "10");
  second.setAttribute("fill", "#d6d6d6");
  pattern.append(background, first, second);
  definitions.append(pattern);
  svg.prepend(definitions);
}

/** A full viewport of renderer padding lets Leaflet move this SVG with CSS
 * during a drag without briefly exposing an unmasked strip. */
export function createOutsideMaskLayer(
  leaflet: Leaflet,
  map: LeafletMap,
): CrystalRoofMaskLayer {
  const renderer = leaflet.svg({
    pane: CRYSTAL_ROOF_MASK_PANE,
    padding: 1,
  });
  const options: GeoJSONOptions & PathOptions = {
    pane: CRYSTAL_ROOF_MASK_PANE,
    renderer,
    interactive: false,
    style: {
      color: "transparent",
      fillColor: `url(#${CHECKERBOARD_PATTERN_ID})`,
      fillOpacity: 1,
      opacity: 0,
      weight: 0,
    },
  };
  const layer = leaflet.geoJSON(undefined, options).addTo(map);
  return {
    show(geometry) {
      const feature: Feature<GeoJsonMultiPolygon> = {
        type: "Feature",
        properties: null,
        geometry,
      };
      layer.clearLayers();
      layer.addData(feature);
      const svg = map.getPane(CRYSTAL_ROOF_MASK_PANE)?.querySelector("svg");
      if (svg instanceof SVGSVGElement) appendCheckerboardPattern(svg);
    },
    hide() {
      layer.clearLayers();
    },
  };
}

export interface CrystalRoofMaskLayer {
  show(geometry: GeoJsonMultiPolygon): void;
  hide(): void;
}

interface TileState {
  controller: AbortController;
  objectUrl?: string;
  unloaded: boolean;
}

/** One documented Leaflet subclass for all fetched proxy layers, created only
 * after the browser-side Leaflet module has loaded. */
function fetchedTileLayerFactory(leaflet: Leaflet) {
  class FetchedTileLayer extends leaflet.TileLayer {
    readonly #states = new WeakMap<HTMLImageElement, TileState>();

    constructor(layerId: string, options: TileLayerOptions) {
      super(
        `/api/crystalroof/tiles/${encodeURIComponent(layerId)}/{z}/{x}/{y}`,
        options,
      );
      this.on("tileunload", (event: TileEvent) => {
        if (!(event.tile instanceof HTMLImageElement)) return;
        const state = this.#states.get(event.tile);
        if (state === undefined) return;
        state.unloaded = true;
        state.controller.abort();
        if (state.objectUrl !== undefined) {
          URL.revokeObjectURL(state.objectUrl);
        }
        this.#states.delete(event.tile);
      });
    }

    override createTile(coordinates: Coords, done: DoneCallback): HTMLElement {
      const tile = document.createElement("img");
      tile.alt = "";
      tile.decoding = "async";
      const state: TileState = {
        controller: new AbortController(),
        unloaded: false,
      };
      this.#states.set(tile, state);
      let finished = false;
      const finish = (error?: Error) => {
        if (finished || state.unloaded) return;
        finished = true;
        if (state.objectUrl !== undefined) {
          URL.revokeObjectURL(state.objectUrl);
        }
        this.#states.delete(tile);
        done(error, tile);
      };
      void fetch(this.getTileUrl(coordinates), {
        signal: state.controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) {
            throw new Error(`tile request returned HTTP ${response.status}`);
          }
          state.objectUrl = URL.createObjectURL(await response.blob());
          tile.onload = () => finish();
          tile.onerror = () => finish(new Error("could not decode map tile"));
          tile.src = state.objectUrl;
        })
        .catch((error: unknown) => {
          if (state.controller.signal.aborted) return;
          finish(error instanceof Error ? error : new Error(String(error)));
        });
      return tile;
    }
  }

  return (layerId: string, options: TileLayerOptions): TileLayer =>
    new FetchedTileLayer(layerId, options);
}

export interface CrystalRoofRasterStack {
  showNormal(): void;
  showMetric(metricId: CrystalRoofMetricId): void;
}

interface ActiveMetric {
  id: CrystalRoofMetricId;
  layer: TileLayer;
}

/** Owns the mutually exclusive raster layers and their Leaflet listeners. */
export function createCrystalRoofRasterStack(
  leaflet: Leaflet,
  map: LeafletMap,
  datasets: readonly CrystalRoofDatasetSummary[],
  onViewChange: (viewId: MapViewId) => void,
  onError: () => void,
): CrystalRoofRasterStack {
  const createFetchedTileLayer = fetchedTileLayerFactory(leaflet);
  const tileOptions: TileLayerOptions = {
    maxNativeZoom: 19,
    maxZoom: 19,
    tileSize: 512,
  };
  const bases = new Map<CrystalRoofBase, TileLayer>([
    [
      "grey",
      createFetchedTileLayer("base-grey", {
        ...tileOptions,
        attribution: "© CrystalRoof · © OpenStreetMap contributors",
        zIndex: 100,
      }),
    ],
    [
      "full",
      createFetchedTileLayer("base-full", {
        ...tileOptions,
        attribution: "© CrystalRoof · © OpenStreetMap contributors",
        zIndex: 100,
      }),
    ],
  ]);
  // This is CrystalRoof's labels-only raster. Its dedicated pane keeps place
  // and road names above thematic tiles and selected-area boundaries.
  const placeLabels = createFetchedTileLayer("labels", {
    ...tileOptions,
    maxNativeZoom: 17,
    pane: CRYSTAL_ROOF_LABEL_PANE,
    zIndex: 1,
  });
  class LoadingGridLayer extends leaflet.GridLayer {
    override createTile(): HTMLElement {
      const tile = document.createElement("div");
      tile.className = "crystalroof-loading-tile";
      tile.setAttribute("aria-hidden", "true");
      return tile;
    }
  }
  const loading = new LoadingGridLayer({
    ...tileOptions,
    className: "crystalroof-loading-layer",
    zIndex: 150,
  });
  const metricLayers = new Map<CrystalRoofMetricId, TileLayer>();
  const datasetByMetric = new Map<
    CrystalRoofMetricId,
    CrystalRoofDatasetSummary
  >();
  for (const dataset of datasets) {
    for (const metric of dataset.metrics) {
      metricLayers.set(
        metric.id,
        createFetchedTileLayer(metric.id, {
          ...tileOptions,
          // The labels-only pane stays fully opaque above this layer while
          // the base map's roads and geography remain readable through it.
          opacity: 0.78,
          zIndex: 200,
        }),
      );
      datasetByMetric.set(metric.id, dataset);
    }
  }
  for (const layer of [
    ...bases.values(),
    placeLabels,
    ...metricLayers.values(),
  ]) {
    layer.once("tileerror", onError);
  }

  let activeBase: TileLayer | undefined;
  let activeMetric: ActiveMetric | undefined;
  const pendingLoads = new Map<TileLayer, () => void>();

  const cancelPendingLoads = () => {
    for (const [layer, onLoad] of pendingLoads) layer.off("load", onLoad);
    pendingLoads.clear();
  };

  const removeActiveMetric = () => {
    if (activeMetric === undefined) return;
    activeMetric.layer.removeFrom(map);
    activeMetric = undefined;
  };

  return {
    showNormal() {
      if (activeMetric === undefined && activeBase === undefined) return;
      // React's layout effects update mask/boundary composition before the
      // browser can paint the imperative raster changes below.
      onViewChange("normal");
      cancelPendingLoads();
      removeActiveMetric();
      activeBase?.removeFrom(map);
      loading.removeFrom(map);
      placeLabels.removeFrom(map);
      activeBase = undefined;
    },

    showMetric(metricId) {
      if (activeMetric?.id === metricId) return;
      const dataset = datasetByMetric.get(metricId);
      const nextMetric = metricLayers.get(metricId);
      if (dataset === undefined || nextMetric === undefined) return;
      const nextBase = bases.get(dataset.base);
      if (nextBase === undefined) return;

      onViewChange(metricId);
      cancelPendingLoads();
      removeActiveMetric();

      // A transition is complete only when every newly added or still-loading
      // member of the intended composition is ready. This prevents the normal
      // map flashing through a translucent metric while its base catches up.
      const requiredLayers = [nextBase, placeLabels, nextMetric].filter(
        (layer) => !map.hasLayer(layer) || layer.isLoading(),
      );
      loading.addTo(map);
      activeMetric = { id: metricId, layer: nextMetric };
      for (const layer of requiredLayers) {
        const onLoad = () => {
          layer.off("load", onLoad);
          pendingLoads.delete(layer);
          if (pendingLoads.size === 0 && activeMetric?.layer === nextMetric) {
            loading.removeFrom(map);
          }
        };
        pendingLoads.set(layer, onLoad);
        layer.on("load", onLoad);
      }

      if (activeBase !== nextBase) {
        activeBase?.removeFrom(map);
        nextBase.addTo(map);
        activeBase = nextBase;
      }
      placeLabels.addTo(map);
      nextMetric.addTo(map);
    },
  };
}

function mapViewOption(
  label: string,
  value: string,
  indent = false,
): HTMLOptionElement {
  const available = MAP_VIEW_OPTION_LENGTH - (indent ? 2 : 0);
  const visibleLabel =
    label.length > available
      ? `${label.slice(0, available - 1).trimEnd()}…`
      : label;
  const option = new Option(
    `${indent ? "\u00a0\u00a0" : ""}${visibleLabel}`,
    value,
  );
  option.title = label;
  option.setAttribute("aria-label", label);
  return option;
}

/** Adds the permanently warm normal map and, when configured, one native
 * three-tier CrystalRoof selector backed by the shared raster stack. */
export function addMapViewLayers(
  leaflet: Leaflet,
  map: LeafletMap,
  datasets: readonly CrystalRoofDatasetSummary[],
  onViewChange: (viewId: MapViewId) => void,
  onError: () => void,
): void {
  leaflet
    .tileLayer(NORMAL_TILE_URL, {
      subdomains: "abc",
      attribution: "© OpenStreetMap contributors",
      maxNativeZoom: 19,
      maxZoom: 19,
      zIndex: 0,
    })
    .addTo(map);
  if (datasets.length === 0) return;
  const rasterStack = createCrystalRoofRasterStack(
    leaflet,
    map,
    datasets,
    onViewChange,
    onError,
  );
  const metricById = new Map<string, CrystalRoofMetricSummary>(
    datasets.flatMap(({ metrics }) =>
      metrics.map((metric) => [metric.id, metric]),
    ),
  );

  const ControlClass = leaflet.Control.extend({
    options: { position: "topright" },
    onAdd() {
      const container = leaflet.DomUtil.create("div", "map-view-control");
      const field = leaflet.DomUtil.create(
        "div",
        "map-view-control__field",
        container,
      );
      const viewSelect = document.createElement("select");
      viewSelect.className = "map-view-control__select";
      field.append(viewSelect);
      viewSelect.setAttribute("aria-label", "Map view");
      viewSelect.append(mapViewOption("Normal", "normal"));
      const groups = new Map<string, HTMLOptGroupElement>();
      for (const dataset of datasets) {
        let group = groups.get(dataset.group);
        if (group === undefined) {
          group = document.createElement("optgroup");
          group.label = dataset.group;
          groups.set(dataset.group, group);
          viewSelect.append(group);
        }
        const datasetHeading = mapViewOption(dataset.label, "");
        datasetHeading.disabled = true;
        group.append(datasetHeading);
        for (const metric of dataset.metrics) {
          group.append(mapViewOption(metric.label, metric.id, true));
        }
      }
      viewSelect.addEventListener("change", () => {
        if (viewSelect.value === "normal") {
          rasterStack.showNormal();
          return;
        }
        const metric = metricById.get(viewSelect.value);
        if (metric !== undefined) rasterStack.showMetric(metric.id);
      });
      const chevron = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "svg",
      );
      chevron.classList.add("map-view-control__chevron");
      chevron.setAttribute("viewBox", "0 0 24 24");
      chevron.setAttribute("aria-hidden", "true");
      const chevronPath = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "polyline",
      );
      chevronPath.setAttribute("points", "9 18 15 12 9 6");
      chevron.append(chevronPath);
      field.append(chevron);
      leaflet.DomEvent.disableClickPropagation(container);
      leaflet.DomEvent.disableScrollPropagation(container);
      return container;
    },
  });
  new ControlClass().addTo(map);
}
