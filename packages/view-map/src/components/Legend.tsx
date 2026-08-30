import {
  Disclosure,
  DisclosureContent,
  DisclosureProvider,
} from "@ariakit/react/disclosure";
import { ChevronRight } from "react-feather";
import type { MapBootstrap } from "../shared/types.ts";

interface LegendProps {
  bootstrap: MapBootstrap;
  hiddenPolygonIds: ReadonlySet<string>;
  onTogglePolygon: (id: string) => void;
}

export function Legend(
  { bootstrap, hiddenPolygonIds, onTogglePolygon }: LegendProps,
) {
  const { polygons } = bootstrap;
  if (polygons.length === 0) return null;

  return (
    <aside className="legend" aria-label="Map legend">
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
    </aside>
  );
}
