import { z } from "zod";
import type { RightmoveClient } from "./http.ts";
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

/**
 * The `--location` value, parsed. A schema rather than a function so a
 * command can pipe its option straight into it and have the issues land
 * under `--location` like every other option's.
 */
export const locationSpecifierSchema: z.ZodType<LocationSpecifier, string> = z
  .string()
  .transform((specifier, ctx) => {
    const reject = (message: string) => {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    if (specifier.includes("^")) {
      return { kind: "identifier", identifier: specifier } as const;
    }
    const separator = specifier.indexOf(":");
    if (separator === -1) {
      return reject(
        `location "${specifier}" is not a <form>:<value> specifier or raw TYPE^ID identifier`,
      );
    }
    const form = specifier.slice(0, separator);
    const value = specifier.slice(separator + 1);
    if (form === "saved-perimeter") {
      if (value.length === 0) {
        return reject("saved-perimeter: requires a name or id");
      }
      return /^\d+$/.test(value)
        ? ({ kind: "saved-id", id: Number(value) } as const)
        : ({ kind: "saved-name", name: value } as const);
    }
    if (form === "point") {
      const match = value.match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
      if (match === null) {
        return reject(`point: requires <longitude>,<latitude>, got "${value}"`);
      }
      const longitude = Number(match[1]);
      const latitude = Number(match[2]);
      if (Math.abs(longitude) > 180 || Math.abs(latitude) > 90) {
        return reject(`point:${value} is outside valid coordinate ranges`);
      }
      return { kind: "point", longitude, latitude } as const;
    }
    if (/^[a-z-]+$/.test(form) && /^\d+$/.test(value)) {
      return { kind: "typed", type: form.toUpperCase(), id: value } as const;
    }
    return reject(
      `unrecognised location form "${form}:" (expected region:, outcode:, postcode:, station:, saved-perimeter:, point:, or a raw TYPE^ID)`,
    );
  });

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
