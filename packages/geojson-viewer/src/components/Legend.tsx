import {
  Disclosure,
  DisclosureContent,
  DisclosureProvider,
} from "@ariakit/react/disclosure";
import { ChevronRight } from "react-feather";
import {
  UNTYPED_POINT_LABEL,
  UNTYPED_POINT_TYPE,
} from "../shared/point-type.ts";
import type { MapBootstrap } from "../shared/types.ts";

interface LegendProps {
  bootstrap: MapBootstrap;
  hiddenPolygonIds: ReadonlySet<string>;
  hiddenPointTypes: ReadonlySet<string>;
  onTogglePolygon: (id: string) => void;
  onTogglePointType: (label: string) => void;
}

export function Legend(
  {
    bootstrap,
    hiddenPolygonIds,
    hiddenPointTypes,
    onTogglePolygon,
    onTogglePointType,
  }: LegendProps,
) {
  const { polygons, pointTypes } = bootstrap;
  if (polygons.length === 0 && pointTypes.length === 0) return null;

  return (
    <aside className="legend" aria-label="Map legend">
      {polygons.length > 0 && (
        <section className="legend__section">
          <h2 className="legend__heading">Areas</h2>
          <ol className="legend__items">
            {polygons.map((polygon) => {
              const isVisible = !hiddenPolygonIds.has(polygon.id);
              const visibilityAction = isVisible ? "Hide" : "Show";
              return (
                <li key={polygon.id}>
                  <DisclosureProvider>
                    <div className="legend__row">
                      <button
                        type="button"
                        className="legend__swatch"
                        aria-label={`${visibilityAction} ${polygon.label}`}
                        aria-pressed={isVisible}
                        onClick={() => onTogglePolygon(polygon.id)}
                      >
                        <span
                          aria-hidden="true"
                          style={{
                            backgroundColor: isVisible
                              ? polygon.color
                              : "transparent",
                            borderColor: polygon.color,
                          }}
                        />
                      </button>
                      <Disclosure className="legend__disclosure">
                        <span>{polygon.label}</span>
                        <ChevronRight
                          className="legend__chevron"
                          size={13}
                          strokeWidth={2}
                          aria-hidden="true"
                          focusable="false"
                        />
                      </Disclosure>
                    </div>
                    <DisclosureContent
                      className="legend__content"
                      role="region"
                      aria-label={`${polygon.label} properties`}
                    >
                      <pre>
                  {JSON.stringify(polygon.properties, null, 2)}
                      </pre>
                    </DisclosureContent>
                  </DisclosureProvider>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {pointTypes.length > 0 && (
        <section className="legend__section">
          <h2 className="legend__heading">Points</h2>
          {
            /* Point types are a legend of kinds, not of features: there is no
              per-type metadata to disclose, so the row is the button. */
          }
          <ol className="legend__items">
            {pointTypes.map((pointType) => {
              const isVisible = !hiddenPointTypes.has(pointType.label);
              const label = pointType.label === UNTYPED_POINT_TYPE
                ? UNTYPED_POINT_LABEL
                : pointType.label;
              return (
                <li key={pointType.label}>
                  <button
                    type="button"
                    className="legend__row legend__type"
                    aria-label={`${
                      isVisible ? "Hide" : "Show"
                    } ${label} points (${pointType.count})`}
                    aria-pressed={isVisible}
                    onClick={() => onTogglePointType(pointType.label)}
                  >
                    <span className="legend__swatch">
                      <span
                        className="legend__swatch-dot"
                        aria-hidden="true"
                        style={{
                          backgroundColor: isVisible
                            ? pointType.color
                            : "transparent",
                          borderColor: pointType.color,
                        }}
                      />
                    </span>
                    <span className="legend__type-label">{label}</span>
                    <span className="legend__type-count" aria-hidden="true">
                      {pointType.count}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </aside>
  );
}
