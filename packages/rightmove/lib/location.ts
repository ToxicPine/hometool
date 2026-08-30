import { EXIT_AUTH, type RightmoveClient, RightmoveError } from "./http.ts";
import {
  listSavedPerimeters,
  requireSavedPerimeter,
} from "./saved_perimeter.ts";
import { encodePolyline, type LatLng } from "./polyline.ts";
import { savedAreaIdentifier, userDefinedAreaIdentifier } from "./perimeter.ts";

// Each form resolves to a list of location identifiers, searched individually
// and aggregated — which is what lets a disjoint region behave as one area.

export type LocationSpecifier =
  | { kind: "identifier"; identifier: string }
  | { kind: "typed"; type: string; id: string }
  | { kind: "saved-id"; id: number }
  | { kind: "saved-name"; name: string }
  | { kind: "point"; longitude: number; latitude: number };

export const locationFormsHelp = `Location forms:
  region:274                 Typed identifier from the lookup command
                             (also outcode:, postcode:, station:, ...)
  saved-perimeter:lakes      Saved perimeter by name; searches every part
                             (needs RIGHTMOVE_SSO2 to resolve the name)
  saved-perimeter:10828774   One saved polygon by id (no sign-in needed)
  point:0.1218,52.2053       Circle around lon,lat sized by --radius
                             (default 1 mile)
  REGION^274                 Raw Rightmove identifier, passed through`;

export function parseLocationSpecifier(specifier: string): LocationSpecifier {
  if (specifier.includes("^")) {
    return { kind: "identifier", identifier: specifier };
  }
  const separator = specifier.indexOf(":");
  if (separator === -1) {
    throw new Error(
      `location "${specifier}" is not a <form>:<value> specifier or raw TYPE^ID identifier`,
    );
  }
  const form = specifier.slice(0, separator);
  const value = specifier.slice(separator + 1);
  if (form === "saved-perimeter") {
    if (value.length === 0) {
      throw new Error("saved-perimeter: requires a name or id");
    }
    return /^\d+$/.test(value)
      ? { kind: "saved-id", id: Number(value) }
      : { kind: "saved-name", name: value };
  }
  if (form === "point") {
    const match = value.match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
    if (match === null) {
      throw new Error(`point: requires <longitude>,<latitude>, got "${value}"`);
    }
    const longitude = Number(match[1]);
    const latitude = Number(match[2]);
    if (Math.abs(longitude) > 180 || Math.abs(latitude) > 90) {
      throw new Error(`point:${value} is outside valid coordinate ranges`);
    }
    return { kind: "point", longitude, latitude };
  }
  if (/^[a-z-]+$/.test(form) && /^\d+$/.test(value)) {
    return { kind: "typed", type: form.toUpperCase(), id: value };
  }
  throw new Error(
    `unrecognised location form "${form}:" (expected region:, outcode:, postcode:, station:, saved-perimeter:, point:, or a raw TYPE^ID)`,
  );
}

export function circlePolyline(
  longitude: number,
  latitude: number,
  radiusMiles: number,
): string {
  const MILES_PER_DEGREE = 69;
  const latitudeDelta = radiusMiles / MILES_PER_DEGREE;
  const longitudeDelta = radiusMiles /
    (MILES_PER_DEGREE * Math.cos((latitude * Math.PI) / 180));
  const SEGMENTS = 32;
  const ring: LatLng[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const angle = (2 * Math.PI * i) / SEGMENTS;
    ring.push([
      latitude + latitudeDelta * Math.sin(angle),
      longitude + longitudeDelta * Math.cos(angle),
    ]);
  }
  return encodePolyline(ring);
}

const DEFAULT_POINT_RADIUS_MILES = 1;

export async function resolveLocationIdentifiers(
  specifier: LocationSpecifier,
  client: RightmoveClient,
  radiusMiles: number | undefined,
): Promise<string[]> {
  switch (specifier.kind) {
    case "identifier":
      return [specifier.identifier];
    case "typed":
      return [`${specifier.type}^${specifier.id}`];
    case "saved-id":
      return [savedAreaIdentifier(specifier.id)];
    case "saved-name": {
      if (client.cookie === undefined) {
        throw new RightmoveError(
          "resolving a saved perimeter by name requires RIGHTMOVE_SSO2 (or use saved-perimeter:<id>)",
          { exitCode: EXIT_AUTH },
        );
      }
      const perimeter = requireSavedPerimeter(
        await listSavedPerimeters(client),
        specifier.name,
      );
      return perimeter.partIds.map(savedAreaIdentifier);
    }
    case "point":
      return [
        userDefinedAreaIdentifier(
          circlePolyline(
            specifier.longitude,
            specifier.latitude,
            radiusMiles ?? DEFAULT_POINT_RADIUS_MILES,
          ),
        ),
      ];
  }
}

// Rightmove's radius filter only applies to typed locations: for drawn areas it
// has no meaning, and for points it is already consumed to size the circle.
export function radiusAppliesTo(specifier: LocationSpecifier): boolean {
  return specifier.kind === "identifier" || specifier.kind === "typed";
}
