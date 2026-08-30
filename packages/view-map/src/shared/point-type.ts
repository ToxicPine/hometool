import type { GeoJsonProperties } from "geojson";

// A point feature may carry a `type` string saying what kind of thing it is —
// "property" from a Rightmove search, whatever a POI index calls its kinds. The
// vocabulary is open, because a viewer only buckets and colours by the label,
// it never interprets it. Producers write the label and nothing else; choosing
// how it is drawn is this app's job alone.

/**
 * Paul Tol's muted qualitative scheme, which stays distinguishable under the
 * common forms of colour blindness. A label's colour is derived from the label
 * itself rather than from where it happens to sit in the file, so re-running a
 * search, or merging in a second producer's points, never repaints the map.
 */
export const POINT_TYPE_COLORS: readonly string[] = [
  "#332288",
  "#88ccee",
  "#44aa99",
  "#117733",
  "#999933",
  "#ddcc77",
  "#cc6677",
  "#882255",
  "#aa4499",
];

/** What a point with no type is drawn as. */
export const UNTYPED_POINT_COLOR = "#262626";

// readPointType rejects blank labels, so the empty string can never be a type a
// file actually carries: it is the legend's and the API's name for the points
// that have none.
export const UNTYPED_POINT_TYPE = "";

export const UNTYPED_POINT_LABEL = "Untyped";

export function colorForPointType(type: string | undefined): string {
  if (type === undefined || type.length === 0) return UNTYPED_POINT_COLOR;
  // FNV-1a over UTF-16 code units: small, dependency-free, and identical in
  // every JavaScript runtime, which is the entire requirement.
  let hash = 2166136261;
  for (let index = 0; index < type.length; index++) {
    hash = Math.imul(hash ^ type.charCodeAt(index), 16777619);
  }
  return POINT_TYPE_COLORS[(hash >>> 0) % POINT_TYPE_COLORS.length];
}

export function readPointType(
  properties: GeoJsonProperties,
): string | undefined {
  const type = properties?.type;
  if (typeof type !== "string") return undefined;
  const trimmed = type.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

export function pointColor(properties: GeoJsonProperties): string {
  return colorForPointType(readPointType(properties));
}

/**
 * Ink that stays legible on a swatch of `color`. A cluster prints its size
 * inside its own colour, and half of a qualitative palette is too light to
 * carry white text, so the contrast is measured rather than assumed.
 */
export function inkForColor(color: string): string {
  const channel = (offset: number) => {
    const value =
      Number.parseInt(color.slice(1 + offset * 2, 3 + offset * 2), 16) /
      255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(1) +
    0.0722 * channel(2);
  return luminance > 0.32 ? "#1a1a1a" : "#ffffff";
}
