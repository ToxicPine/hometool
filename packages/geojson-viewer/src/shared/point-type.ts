import type { GeoJsonProperties } from "geojson";

// A point feature may carry a `type` string saying what kind of thing it is —
// "property" from a Rightmove search, whatever a POI index calls its kinds. The
// vocabulary is open, because a viewer only buckets and colours by the label,
// it never interprets it. Producers write the label and nothing else; choosing
// how it is drawn is this app's job alone.

/** What a point with no type is drawn as. */
export const UNTYPED_POINT_COLOR = "#262626";

// readPointType rejects blank labels, so the empty string can never be a type a
// file actually carries: it is the legend's and the API's name for the points
// that have none.
export const UNTYPED_POINT_TYPE = "";

export const UNTYPED_POINT_LABEL = "Untyped";

function hashPointType(type: string): number {
  // FNV-1a over UTF-16 code units: small, dependency-free, and identical in
  // every JavaScript runtime. The final avalanche keeps nearby labels from
  // inheriting similar hues from correlated low bits in the base hash.
  let hash = 2166136261;
  for (let index = 0; index < type.length; index++) {
    hash = Math.imul(hash ^ type.charCodeAt(index), 16777619);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  return (hash ^ hash >>> 16) >>> 0;
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const s = saturation / 100;
  const l = lightness / 100;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const sector = hue / 60;
  const intermediate = chroma * (1 - Math.abs(sector % 2 - 1));
  const [red, green, blue] = sector < 1
    ? [chroma, intermediate, 0]
    : sector < 2
    ? [intermediate, chroma, 0]
    : sector < 3
    ? [0, chroma, intermediate]
    : sector < 4
    ? [0, intermediate, chroma]
    : sector < 5
    ? [intermediate, 0, chroma]
    : [chroma, 0, intermediate];
  const offset = l - chroma / 2;
  return `#${
    [red, green, blue]
      .map((channel) =>
        Math.round((channel + offset) * 255).toString(16).padStart(2, "0")
      )
      .join("")
  }`;
}

/**
 * Generate a stable colour from the type label itself. Different parts of the
 * hash control hue, saturation and lightness, so the vocabulary is unbounded
 * and does not wrap around a fixed palette. The ranges keep markers colourful
 * without making them too pale against the map or too dark to tell apart.
 */
export function colorForPointType(type: string | undefined): string {
  if (type === undefined || type.length === 0) return UNTYPED_POINT_COLOR;
  const hash = hashPointType(type);
  const hue = hash % 360;
  const saturation = 58 + ((hash >>> 9) % 17);
  const lightness = 40 + ((hash >>> 17) % 9);
  return hslToHex(hue, saturation, lightness);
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
 * inside its own colour, and generated colours vary in luminance, so the
 * contrast is measured rather than assumed.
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
