import type { Feature, FeatureCollection, Geometry, Point } from "geojson";
import type {
  GeoJSON as LeafletGeoJSON,
  Map as LeafletMap,
  Marker,
} from "leaflet";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { inkForColor } from "../shared/point-type.ts";
import type {
  MapBootstrap,
  PointDetail,
  ViewportProperties,
} from "../shared/types.ts";
import { Legend } from "./Legend.tsx";
import { PointDialog } from "./PointDialog.tsx";
import { ToastRegion } from "./ToastRegion.tsx";

const EMPTY_POINTS: FeatureCollection<Point, ViewportProperties> = {
  type: "FeatureCollection",
  features: [],
};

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

// The API goes to some trouble to say what was wrong ({"error": ...});
// surface that instead of just the status code.
async function describeFailure(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const body = await response.json() as { error?: unknown };
    if (typeof body.error === "string" && body.error !== "") {
      return `${fallback} (${response.status}): ${body.error}`;
    }
  } catch {
    // not a JSON body; the status is all we have
  }
  return `${fallback} (${response.status})`;
}

function buildPointViewportUrl(
  map: LeafletMap,
  hiddenPointTypes: ReadonlySet<string>,
): string {
  const bounds = map.getBounds();
  const search = new URLSearchParams({
    west: String(bounds.getWest()),
    south: String(bounds.getSouth()),
    east: String(bounds.getEast()),
    north: String(bounds.getNorth()),
    zoom: String(map.getZoom()),
  });
  // Hidden types are dropped before clustering, so cluster counts keep matching
  // what the map is showing rather than what the file holds.
  for (const type of hiddenPointTypes) search.append("hide", type);
  return `/api/points?${search}`;
}

export function MapPage({ bootstrap }: MapPageProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const leafletMapRef = useRef<LeafletMap | null>(null);
  const polygonLayersRef = useRef<Map<string, LeafletGeoJSON>>(new Map());
  const selectedPointMarkerRef = useRef<HTMLElement | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<PointDetail | null>(null);
  const [hiddenPolygonIds, setHiddenPolygonIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const hiddenPolygonIdsRef = useRef(hiddenPolygonIds);
  hiddenPolygonIdsRef.current = hiddenPolygonIds;
  const [hiddenPointTypes, setHiddenPointTypes] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const hiddenPointTypesRef = useRef(hiddenPointTypes);
  hiddenPointTypesRef.current = hiddenPointTypes;
  const refreshVisiblePointsRef = useRef<() => void>(() => {});
  const [mapStatus, setMapStatus] = useState("Loading map");

  useEffect(() => {
    const mapContainer = mapContainerRef.current;
    if (mapContainer === null) return;
    let disposed = false;
    let leafletMap: LeafletMap | undefined;
    let viewportRequestController: AbortController | undefined;
    let viewportRequestTimer: ReturnType<typeof setTimeout> | undefined;

    void import("leaflet").then((leaflet) => {
      if (disposed) return;
      const [west, south, east, north] = bootstrap.bounds;
      const londonBounds = leaflet.latLngBounds([south, west], [north, east]);
      const map = leaflet.map(mapContainer, {
        maxBounds: londonBounds,
        maxBoundsViscosity: 1,
        zoomControl: false,
        attributionControl: true,
      });
      leafletMap = map;
      leafletMapRef.current = map;
      const minZoom = map.getBoundsZoom(
        londonBounds,
        true,
        leaflet.point(28, 28),
      );
      map.setView(londonBounds.getCenter(), minZoom, { animate: false });
      map.setMinZoom(minZoom);
      map.attributionControl?.setPrefix(false);
      leaflet.control.zoom({ position: "bottomright" }).addTo(map);
      leaflet.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        subdomains: "abc",
        attribution: "© OpenStreetMap contributors",
      }).addTo(map);
      const polygonLayers = new Map<string, LeafletGeoJSON>();
      for (const polygon of bootstrap.polygons) {
        const polygonFeature: Feature = {
          type: "Feature",
          id: polygon.id,
          properties: null,
          geometry: polygon.geometry,
        };
        const polygonLayer = leaflet.geoJSON(polygonFeature, {
          style: {
            color: polygon.color,
            fillColor: polygon.color,
            fillOpacity: 0.22,
            opacity: 0.9,
            weight: 2,
          },
        });
        polygonLayers.set(polygon.id, polygonLayer);
        if (!hiddenPolygonIdsRef.current.has(polygon.id)) {
          polygonLayer.addTo(map);
        }
      }
      polygonLayersRef.current = polygonLayers;

      async function loadPointDetails(id: string) {
        setMapStatus("Loading point details");
        try {
          const response = await fetch(`/api/points/${encodeURIComponent(id)}`);
          if (!response.ok) {
            throw new Error(
              await describeFailure(response, "point detail request failed"),
            );
          }
          setSelectedPoint(await response.json() as PointDetail);
          setMapStatus("Point details open");
        } catch (error: unknown) {
          const message = error instanceof Error
            ? error.message
            : "Could not load point details";
          setMapStatus(message);
          toast.error(message);
        }
      }

      const pointMarkerLayer: LeafletGeoJSON = leaflet.geoJSON(EMPTY_POINTS, {
        pointToLayer: (pointFeature, position) => {
          const pointProperties = pointFeature.properties as ViewportProperties;
          if (pointProperties.cluster) {
            const markerSize = pointProperties.pointCount >= 100
              ? 44
              : pointProperties.pointCount >= 25
              ? 38
              : 32;
            return leaflet.marker(position, {
              title:
                `Zoom into cluster of ${pointProperties.pointCount} points`,
              icon: leaflet.divIcon({
                className: "point-cluster",
                html: `<span>${pointProperties.pointCount}</span>`,
                iconSize: [markerSize, markerSize],
                iconAnchor: [markerSize / 2, markerSize / 2],
              }),
            });
          }
          return leaflet.marker(position, {
            title: pointProperties.type.length === 0
              ? "Open point details"
              : `Open details for this ${pointProperties.type}`,
            icon: leaflet.divIcon({
              className: "point-dot",
              iconSize: [24, 24],
              iconAnchor: [12, 12],
            }),
          });
        },
        onEachFeature: (pointFeature, markerLayer) => {
          const pointProperties = pointFeature.properties as ViewportProperties;
          const markerLabel = pointProperties.cluster
            ? `Zoom into cluster of ${pointProperties.pointCount} points`
            : `Open details for point ${pointProperties.id}`;
          const dressMarker = () => {
            const element = (markerLayer as Marker).getElement();
            element?.setAttribute("aria-label", markerLabel);
            // Set rather than interpolated into the icon's HTML, so the colour
            // stays a value the browser parses as one.
            element?.style.setProperty("--point-color", pointProperties.color);
            element?.style.setProperty(
              "--point-ink",
              inkForColor(pointProperties.color),
            );
          };
          markerLayer.on("add", dressMarker);
          markerLayer.on("click", () => {
            if (pointProperties.cluster) {
              const coordinates = (pointFeature.geometry as Point).coordinates;
              map.setView(
                [coordinates[1], coordinates[0]],
                pointProperties.expansionZoom,
                {
                  animate: true,
                },
              );
            } else {
              selectedPointMarkerRef.current =
                (markerLayer as Marker).getElement() ?? null;
              void loadPointDetails(pointProperties.id);
            }
          });
        },
      }).addTo(map);

      async function refreshVisiblePoints() {
        viewportRequestController?.abort();
        viewportRequestController = new AbortController();
        try {
          const response = await fetch(
            buildPointViewportUrl(map, hiddenPointTypesRef.current),
            { signal: viewportRequestController.signal },
          );
          if (!response.ok) {
            throw new Error(
              await describeFailure(response, "point request failed"),
            );
          }
          const points = await response.json() as FeatureCollection<
            Point,
            ViewportProperties
          >;
          pointMarkerLayer.clearLayers();
          pointMarkerLayer.addData(points as FeatureCollection<Geometry>);
          setMapStatus(
            bootstrap.summary.pointCount === 0
              ? "Map ready; no points"
              : "Map ready",
          );
        } catch (error: unknown) {
          if (!(error instanceof DOMException && error.name === "AbortError")) {
            const message = error instanceof Error
              ? error.message
              : "Could not load points";
            setMapStatus(message);
            toast.error(message, { id: "viewport-error" });
          }
        }
      }

      function scheduleVisiblePointRefresh() {
        clearTimeout(viewportRequestTimer);
        viewportRequestTimer = setTimeout(
          () => void refreshVisiblePoints(),
          120,
        );
      }

      mapContainer.setAttribute("aria-label", "Interactive map of London");
      mapContainer.setAttribute("role", "application");
      mapContainer.tabIndex = 0;
      map.on("moveend", scheduleVisiblePointRefresh);
      refreshVisiblePointsRef.current = scheduleVisiblePointRefresh;
      void refreshVisiblePoints();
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
      clearTimeout(viewportRequestTimer);
      viewportRequestController?.abort();
      refreshVisiblePointsRef.current = () => {};
      leafletMap?.remove();
      if (leafletMapRef.current === leafletMap) leafletMapRef.current = null;
      polygonLayersRef.current.clear();
    };
  }, [bootstrap]);

  useEffect(() => {
    refreshVisiblePointsRef.current();
  }, [hiddenPointTypes]);

  useEffect(() => {
    const map = leafletMapRef.current;
    if (map === null) return;
    for (const [id, layer] of polygonLayersRef.current) {
      const shouldShow = !hiddenPolygonIds.has(id);
      if (shouldShow && !map.hasLayer(layer)) layer.addTo(map);
      if (!shouldShow && map.hasLayer(layer)) layer.removeFrom(map);
    }
  }, [hiddenPolygonIds]);

  return (
    <main className="map-page">
      <Legend
        bootstrap={bootstrap}
        hiddenPolygonIds={hiddenPolygonIds}
        hiddenPointTypes={hiddenPointTypes}
        onTogglePolygon={(id) => setHiddenPolygonIds(toggled(id))}
        onTogglePointType={(label) => setHiddenPointTypes(toggled(label))}
      />
      <div ref={mapContainerRef} className="map" />
      <ToastRegion />
      <p className="sr-only" role="status" aria-live="polite">
        {mapStatus}
      </p>
      <PointDialog
        point={selectedPoint}
        returnFocus={selectedPointMarkerRef.current ?? mapContainerRef.current}
        onClose={() => {
          setSelectedPoint(null);
          setMapStatus("Map ready");
        }}
      />
    </main>
  );
}
