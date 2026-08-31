import type { Feature, FeatureCollection, Point } from "geojson";
import type { GeoJSON as LeafletGeoJSON, Map as LeafletMap } from "leaflet";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { inkForColor } from "../shared/point-type.ts";
import {
  type Bounds,
  type MapBootstrap,
  type PointDetail,
  pointDetailSchema,
  type PolygonSummary,
  viewportFeatureCollectionSchema,
  type ViewportPointProperties,
  type ViewportProperties,
} from "../shared/types.ts";
import { Legend } from "./Legend.tsx";
import { PointDialog } from "./PointDialog.tsx";
import { ToastRegion } from "./ToastRegion.tsx";

type Leaflet = typeof import("leaflet");

const EMPTY_POINTS: FeatureCollection<Point, ViewportProperties> = {
  type: "FeatureCollection",
  features: [],
};

// A pan or a zoom animation ends in a flurry of events; waiting this long
// before asking the server turns each gesture into one request.
const VIEWPORT_SETTLE_MS = 120;

interface MapPageProps {
  bootstrap: MapBootstrap;
}

function toggled(key: string) {
  return (current: ReadonlySet<string>): ReadonlySet<string> => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  };
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

// The API goes to some trouble to say what was wrong ({"error": ...});
// surface that instead of just the status code.
export async function describeFailure(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" && body !== null && "error" in body &&
      typeof body.error === "string" && body.error !== ""
    ) {
      return `${fallback} (${response.status}): ${body.error}`;
    }
  } catch (error: unknown) {
    // An abort mid-read is the caller's navigation, not this failure's shape.
    if (isAbort(error)) throw error;
    // not a JSON body; the status is all we have
  }
  return `${fallback} (${response.status})`;
}

/** One wording for a marker's tooltip and for its accessible name alike. */
export function markerLabel(properties: ViewportProperties): string {
  if (properties.cluster) {
    return `Zoom into cluster of ${properties.pointCount} points`;
  }
  return properties.type.length === 0
    ? "Open point details"
    : `Open details for this ${properties.type}`;
}

export function pointViewportUrl(
  [west, south, east, north]: Bounds,
  zoom: number,
  hiddenPointTypes: ReadonlySet<string>,
): string {
  const search = new URLSearchParams({
    west: String(west),
    south: String(south),
    east: String(east),
    north: String(north),
    zoom: String(zoom),
  });
  // Hidden types are dropped before clustering, so cluster counts keep matching
  // what the map is showing rather than what the file holds.
  for (const type of hiddenPointTypes) search.append("hide", type);
  return `/api/points?${search}`;
}

function createMap(
  leaflet: Leaflet,
  container: HTMLElement,
  [west, south, east, north]: Bounds,
): LeafletMap {
  const londonBounds = leaflet.latLngBounds([south, west], [north, east]);
  const map = leaflet.map(container, {
    maxBounds: londonBounds,
    maxBoundsViscosity: 1,
    zoomControl: false,
    attributionControl: true,
  });
  const minZoom = map.getBoundsZoom(londonBounds, true, leaflet.point(28, 28));
  map.setView(londonBounds.getCenter(), minZoom, { animate: false });
  map.setMinZoom(minZoom);
  map.attributionControl?.setPrefix(false);
  leaflet.control.zoom({ position: "bottomright" }).addTo(map);
  leaflet.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    subdomains: "abc",
    attribution: "© OpenStreetMap contributors",
  }).addTo(map);
  return map;
}

/** The area layers, by feature id and unattached: the legend decides which
 * of them are on the map. */
function createPolygonLayers(
  leaflet: Leaflet,
  polygons: readonly PolygonSummary[],
): ReadonlyMap<string, LeafletGeoJSON> {
  return new Map(polygons.map((polygon) => {
    const feature: Feature = {
      type: "Feature",
      id: polygon.id,
      properties: null,
      geometry: polygon.geometry,
    };
    return [
      polygon.id,
      leaflet.geoJSON(feature, {
        style: {
          color: polygon.color,
          fillColor: polygon.color,
          fillOpacity: 0.22,
          opacity: 0.9,
          weight: 2,
        },
      }),
    ];
  }));
}

function clusterMarkerSize(pointCount: number): number {
  return pointCount >= 100 ? 44 : pointCount >= 25 ? 38 : 32;
}

/** The (initially empty) layer every viewport response is drawn into.
 * Clicking a cluster zooms into it; clicking a point calls `onSelect`. */
function createMarkerLayer(
  leaflet: Leaflet,
  map: LeafletMap,
  onSelect: (
    point: ViewportPointProperties,
    marker: HTMLElement | null,
  ) => void,
): LeafletGeoJSON {
  // Each marker is wired where it is created: pointToLayer holds the
  // concrete Marker, so no later callback has to cast Leaflet's generic
  // Layer back into one.
  return leaflet.geoJSON<ViewportProperties, Point>(EMPTY_POINTS, {
    pointToLayer: ({ properties, geometry }, position) => {
      const size = properties.cluster
        ? clusterMarkerSize(properties.pointCount)
        : 24;
      const marker = leaflet.marker(position, {
        title: markerLabel(properties),
        icon: leaflet.divIcon({
          className: properties.cluster ? "point-cluster" : "point-dot",
          ...(properties.cluster
            ? { html: `<span>${properties.pointCount}</span>` }
            : {}),
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        }),
      });
      marker.on("add", () => {
        const element = marker.getElement();
        element?.setAttribute("aria-label", markerLabel(properties));
        // Set rather than interpolated into the icon's HTML, so the colour
        // stays a value the browser parses as one.
        element?.style.setProperty("--point-color", properties.color);
        element?.style.setProperty(
          "--point-ink",
          inkForColor(properties.color),
        );
      });
      marker.on("click", () => {
        if (!properties.cluster) {
          onSelect(properties, marker.getElement() ?? null);
          return;
        }
        const [longitude, latitude] = geometry.coordinates;
        map.setView([latitude, longitude], properties.expansionZoom, {
          animate: true,
        });
      });
      return marker;
    },
  }).addTo(map);
}

export function MapPage({ bootstrap }: MapPageProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const polygonLayersRef = useRef<ReadonlyMap<string, LeafletGeoJSON>>(
    new Map(),
  );
  const markerLayerRef = useRef<LeafletGeoJSON | null>(null);
  const [map, setMap] = useState<LeafletMap | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [selectedMarker, setSelectedMarker] = useState<HTMLElement | null>(
    null,
  );
  const [selectedPoint, setSelectedPoint] = useState<PointDetail | null>(null);
  const [hiddenPolygonIds, setHiddenPolygonIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [hiddenPointTypes, setHiddenPointTypes] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // Bumped once the map settles somewhere new, so that fetching points stays
  // an effect of state rather than a callback reaching back into the map.
  const [viewportVersion, setViewportVersion] = useState(0);
  const [mapStatus, setMapStatus] = useState("Loading map");
  const readyStatus = bootstrap.pointTypes.length === 0
    ? "Map ready; no points"
    : "Map ready";

  useEffect(() => {
    const container = mapContainerRef.current;
    if (container === null) return;
    let created: LeafletMap | undefined;
    let disposed = false;

    void import("leaflet").then((leaflet) => {
      if (disposed) return;
      created = createMap(leaflet, container, bootstrap.bounds);
      polygonLayersRef.current = createPolygonLayers(
        leaflet,
        bootstrap.polygons,
      );
      markerLayerRef.current = createMarkerLayer(
        leaflet,
        created,
        (point, marker) => {
          setSelectedMarker(marker);
          setSelectedPointId(point.id);
        },
      );
      created.on("moveend", () => setViewportVersion((version) => version + 1));
      // Last, so that the effects keyed on the map find its layers in place.
      setMap(created);
    }).catch((error: unknown) => {
      if (disposed) return;
      const message = error instanceof Error
        ? error.message
        : "Could not initialize the map";
      setMapStatus(message);
      toast.error(message, { id: "map-error" });
    });

    return () => {
      disposed = true;
      created?.remove();
      polygonLayersRef.current = new Map();
      markerLayerRef.current = null;
      setMap(null);
    };
  }, [bootstrap]);

  // Which areas are drawn. Keyed on the map as well as on the legend, so a
  // toggle made while Leaflet was still loading is applied once it arrives.
  useEffect(() => {
    if (map === null) return;
    for (const [id, layer] of polygonLayersRef.current) {
      const shouldShow = !hiddenPolygonIds.has(id);
      if (shouldShow && !map.hasLayer(layer)) layer.addTo(map);
      if (!shouldShow && map.hasLayer(layer)) layer.removeFrom(map);
    }
  }, [map, hiddenPolygonIds]);

  // Which points are drawn: everything in view, minus the hidden types.
  useEffect(() => {
    const markerLayer = markerLayerRef.current;
    if (map === null || markerLayer === null) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const view = map.getBounds();
        const response = await fetch(
          pointViewportUrl(
            [view.getWest(), view.getSouth(), view.getEast(), view.getNorth()],
            map.getZoom(),
            hiddenPointTypes,
          ),
          { signal: controller.signal },
        );
        if (!response.ok) {
          throw new Error(
            await describeFailure(response, "point request failed"),
          );
        }
        // Decoded in full before the old markers go, so a payload that turns
        // out malformed leaves the map showing what it showed.
        const payload = viewportFeatureCollectionSchema.safeParse(
          await response.json(),
        );
        if (!payload.success) {
          throw new Error(
            "the server's point payload does not match what this viewer expects",
          );
        }
        markerLayer.clearLayers();
        markerLayer.addData(payload.data);
        setMapStatus(readyStatus);
      } catch (error: unknown) {
        if (isAbort(error)) return;
        const message = error instanceof Error
          ? error.message
          : "Could not load points";
        setMapStatus(message);
        toast.error(message, { id: "viewport-error" });
      }
    }, VIEWPORT_SETTLE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [map, hiddenPointTypes, viewportVersion, readyStatus]);

  // The metadata behind the marker the viewer just clicked.
  useEffect(() => {
    if (selectedPointId === null) return;
    const controller = new AbortController();
    setMapStatus("Loading point details");
    void (async () => {
      try {
        const response = await fetch(
          `/api/points/${encodeURIComponent(selectedPointId)}`,
          { signal: controller.signal },
        );
        if (!response.ok) {
          throw new Error(
            await describeFailure(response, "point detail request failed"),
          );
        }
        const payload = pointDetailSchema.safeParse(await response.json());
        if (!payload.success) {
          throw new Error(
            "the server's point detail does not match what this viewer expects",
          );
        }
        setSelectedPoint(payload.data);
        setMapStatus("Point details open");
      } catch (error: unknown) {
        if (isAbort(error)) return;
        // This click is over: with the id cleared, clicking the marker again
        // asks again instead of doing nothing.
        setSelectedPointId(null);
        const message = error instanceof Error
          ? error.message
          : "Could not load point details";
        setMapStatus(message);
        toast.error(message, { id: "point-detail-error" });
      }
    })();
    return () => controller.abort();
  }, [selectedPointId]);

  return (
    <main className="map-page">
      <Legend
        bootstrap={bootstrap}
        hiddenPolygonIds={hiddenPolygonIds}
        hiddenPointTypes={hiddenPointTypes}
        onTogglePolygon={(id) => setHiddenPolygonIds(toggled(id))}
        onTogglePointType={(label) => setHiddenPointTypes(toggled(label))}
      />
      <div
        ref={mapContainerRef}
        className="map"
        role="application"
        tabIndex={0}
        aria-label="Interactive map of London"
      />
      <ToastRegion />
      <p className="sr-only" role="status" aria-live="polite">
        {mapStatus}
      </p>
      <PointDialog
        point={selectedPoint}
        returnFocus={selectedMarker ?? mapContainerRef.current}
        onClose={() => {
          setSelectedPointId(null);
          setSelectedPoint(null);
          setMapStatus(readyStatus);
        }}
      />
    </main>
  );
}
