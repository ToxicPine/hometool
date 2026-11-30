import { z } from "zod";
import { Coords } from "@hometool/traveltime-client/generated/schemas/coords.zod.ts";
import { RequestTransportation } from "@hometool/traveltime-client/generated/schemas/requestTransportation.zod.ts";
import { RequestTransportationDistanceMap } from "@hometool/traveltime-client/generated/schemas/requestTransportationDistanceMap.zod.ts";
import { RequestTransportationFast } from "@hometool/traveltime-client/generated/schemas/requestTransportationFast.zod.ts";
import { TimeMapGetParams } from "@hometool/traveltime-client/generated/schemas/timeMapGetParams.zod.ts";

// Transportation mode enums, reused from the generated Zod schemas so the CLI
// can never drift from the OpenAPI specification.
export const fullModes = RequestTransportation.shape.type;
export const fastModes = RequestTransportationFast.shape.type;
export const distanceModes = RequestTransportationDistanceMap.shape.type;
export const simpleModes = TimeMapGetParams.shape.type;

// The generic option shapes are shared with every other CLI here; what
// follows are the TravelTime-specific value parsers.
export {
  flagOption,
  rangedIntegerOption,
  repeatableOption,
  stringOption,
  valueOption,
} from "@hometool/misc/options";

/**
 * Reports every missing option in `flags`, one issue each, and narrows them
 * away so a transform can read them straight off `options` afterwards.
 */
export function requireAll<
  Options extends object,
  const Flag extends Extract<keyof Options, string>,
>(
  options: Options,
  ctx: z.core.$RefinementCtx,
  flags: readonly Flag[],
): options is Options & { [Key in Flag]-?: NonNullable<Options[Key]> } {
  let complete = true;
  for (const flag of flags) {
    if (options[flag] === undefined) {
      ctx.addIssue({
        code: "custom",
        message: `missing required option --${flag}`,
      });
      complete = false;
    }
  }
  return complete;
}

function parseNumberPair(text: string): [number, number] | undefined {
  const match = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (match === null) {
    return undefined;
  }
  return [Number(match[1]), Number(match[2])];
}

/** "51.5,-0.12" -> { lat, lng }, range-checked by the generated Coords schema. */
export const coordsValue = z
  .string()
  .transform((text, ctx) => {
    const pair = parseNumberPair(text);
    if (pair === undefined) {
      ctx.addIssue({
        code: "custom",
        message: `expected coordinates as <lat>,<lng>, got "${text}"`,
      });
      return z.NEVER;
    }
    return { lat: pair[0], lng: pair[1] };
  })
  .pipe(Coords);

export type Coordinates = z.output<typeof Coords>;

/** Where a grid search starts or ends: coordinates, or a cell's centroid. */
export type SearchPoint =
  Coordinates | { h3_centroid: string } | { geohash_centroid: string };

/**
 * A location for the H3 and geohash endpoints: either "lat,lng" coordinates
 * or a bare cell index, which is sent as the given centroid property.
 */
export function pointValue(
  centroidKey: "h3_centroid" | "geohash_centroid",
): z.ZodType<SearchPoint, string> {
  return z.string().transform((text, ctx) => {
    if (text.includes(",")) {
      const parsed = coordsValue.safeParse(text);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({ code: "custom", message: issue.message });
        }
        return z.NEVER;
      }
      return parsed.data;
    }
    if (!/^[0-9a-z]+$/i.test(text)) {
      ctx.addIssue({
        code: "custom",
        message: `expected <lat>,<lng> coordinates or a ${centroidKey.replace(
          "_centroid",
          "",
        )} cell index, got "${text}"`,
      });
      return z.NEVER;
    }
    return centroidKey === "h3_centroid"
      ? { h3_centroid: text }
      : { geohash_centroid: text };
  });
}

/**
 * A location with an optional identifier: "[id=]<lat>,<lng>". Without an id
 * the coordinate text itself becomes the id, so API results remain easy to
 * correlate with the command line.
 */
export const locationValue = z.string().transform((text, ctx) => {
  const separator = text.indexOf("=");
  const id = separator === -1 ? text.trim() : text.slice(0, separator).trim();
  const coordsText = separator === -1 ? text : text.slice(separator + 1);
  if (id.length === 0) {
    ctx.addIssue({
      code: "custom",
      message: `location id must not be empty in "${text}"`,
    });
    return z.NEVER;
  }
  const coords = coordsValue.safeParse(coordsText);
  if (!coords.success) {
    for (const issue of coords.error.issues) {
      ctx.addIssue({
        code: "custom",
        message: `location "${text}": ${issue.message}`,
      });
    }
    return z.NEVER;
  }
  return { id, coords: coords.data };
});

/** "1800", "1800s", "45m" or "2h" -> whole seconds. */
export const durationValue = z.string().transform((text, ctx) => {
  const match = text.match(/^\s*(\d+(?:\.\d+)?)\s*(s|m|h)?\s*$/i);
  if (match === null) {
    ctx.addIssue({
      code: "custom",
      message: `expected a duration such as 1800, 45m or 2h, got "${text}"`,
    });
    return z.NEVER;
  }
  const unit = (match[2] ?? "s").toLowerCase();
  return Math.round(
    Number(match[1]) * (unit === "h" ? 3600 : unit === "m" ? 60 : 1),
  );
});

const MIN_TRAVEL_TIME = 60;

/** A travel time bounded to the given endpoint's documented limit. */
export function travelTimeValue(maxSeconds: number) {
  return durationValue.pipe(
    z
      .number()
      .min(MIN_TRAVEL_TIME, {
        error: `travel time must be at least ${MIN_TRAVEL_TIME} seconds`,
      })
      .max(maxSeconds, {
        error: `travel time may not exceed ${maxSeconds} seconds (${
          maxSeconds / 3600
        } hours) on this endpoint`,
      }),
  );
}

/** The --travel-time help line, derived from the same cap as the parser. */
export function travelTimeHelp(maxSeconds: number): string {
  return `Maximum travel time (${MIN_TRAVEL_TIME}s to ${
    maxSeconds / 3600
  }h), e.g. 1800, 45m or 2h`;
}

/** "800", "800m" or "5km" -> whole meters, bounded per the specification. */
export const distanceValue = z
  .string()
  .transform((text, ctx) => {
    const match = text.match(/^\s*(\d+(?:\.\d+)?)\s*(m|km)?\s*$/i);
    if (match === null) {
      ctx.addIssue({
        code: "custom",
        message: `expected a distance such as 800, 800m or 5km, got "${text}"`,
      });
      return z.NEVER;
    }
    const unit = (match[2] ?? "m").toLowerCase();
    return Math.round(Number(match[1]) * (unit === "km" ? 1000 : 1));
  })
  .pipe(
    z
      .number()
      .min(75, { error: "travel distance must be at least 75 meters" })
      .max(800000, { error: "travel distance may not exceed 800000 meters" }),
  );

/**
 * "now" or an ISO 8601 timestamp. The timezone is required: every endpoint
 * rejects a naive local time, so accepting one here would only move the
 * failure to the server (or worse, past it).
 */
export const timeValue = z
  .string()
  .transform((text) => (text === "now" ? new Date().toISOString() : text))
  .pipe(
    z.iso.datetime({
      offset: true,
      error:
        'expected "now" or an ISO 8601 time with timezone such as 2026-09-01T08:30:00Z',
    }),
  );

/** "0.1" -> 0..1 share of postcodes that must be reachable. */
export const thresholdValue = z
  .string()
  .transform((text, ctx) => {
    const value = Number(text);
    if (text.trim() === "" || Number.isNaN(value)) {
      ctx.addIssue({
        code: "custom",
        message: `expected a number between 0 and 1, got "${text}"`,
      });
      return z.NEVER;
    }
    return value;
  })
  .pipe(
    z.number().min(0, { error: "threshold must be at least 0" }).max(1, {
      error: "threshold may not exceed 1",
    }),
  );

/** "min-lat,min-lng,max-lat,max-lng" bounding box for geocoding. */
export const boundsValue = z.string().transform((text, ctx) => {
  const reject = (message: string) => {
    ctx.addIssue({ code: "custom", message });
    return z.NEVER;
  };
  const parts = text.split(",").map((part) => part.trim());
  const numbers = parts.map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => part === "") ||
    numbers.some((value) => !Number.isFinite(value))
  ) {
    return reject(
      `expected bounds as <min-lat>,<min-lng>,<max-lat>,<max-lng>, got "${text}"`,
    );
  }
  const [minLat, minLng, maxLat, maxLng] = numbers;
  if (Math.abs(minLat) > 90 || Math.abs(maxLat) > 90) {
    return reject(`bounds latitudes must be within -90 to 90, got "${text}"`);
  }
  if (Math.abs(minLng) > 180 || Math.abs(maxLng) > 180) {
    return reject(
      `bounds longitudes must be within -180 to 180, got "${text}"`,
    );
  }
  if (minLat >= maxLat || minLng >= maxLng) {
    return reject(
      `bounds must run south-west to north-east: <min-lat> below <max-lat> and <min-lng> below <max-lng>, got "${text}"`,
    );
  }
  return parts.join(",");
});

export interface UntimedSearch<Point> {
  direction: "departure" | "arrival";
  point: Point;
}

export interface TimedSearch<Point> extends UntimedSearch<Point> {
  time: string;
}

/**
 * Resolves the mutually exclusive --from/--to and --depart/--arrive flags
 * into a single directed search. --depart pairs with --from and --arrive
 * pairs with --to; when no time is given the search defaults to leaving or
 * arriving now.
 */
export function resolveTimedSearch<Point>(
  options: {
    from?: Point;
    to?: Point;
    depart?: string;
    arrive?: string;
  },
  ctx: z.core.$RefinementCtx,
): TimedSearch<Point> | undefined {
  const issue = (message: string) => ctx.addIssue({ code: "custom", message });
  if (options.from !== undefined && options.to !== undefined) {
    issue("options --from and --to are mutually exclusive");
    return undefined;
  }
  if (options.from === undefined && options.to === undefined) {
    issue("either --from or --to is required");
    return undefined;
  }
  if (options.depart !== undefined && options.arrive !== undefined) {
    issue("options --depart and --arrive are mutually exclusive");
    return undefined;
  }
  if (options.from !== undefined) {
    if (options.arrive !== undefined) {
      issue("--arrive cannot be combined with --from; use --depart");
      return undefined;
    }
    return {
      direction: "departure",
      point: options.from,
      time: options.depart ?? new Date().toISOString(),
    };
  }
  if (options.depart !== undefined) {
    issue("--depart cannot be combined with --to; use --arrive");
    return undefined;
  }
  // --from is settled above and "neither given" already returned, so --to is
  // present here; the compiler cannot correlate the two optionals, so say it
  // as a guard rather than a cast.
  if (options.to === undefined) {
    issue("either --from or --to is required");
    return undefined;
  }
  return {
    direction: "arrival",
    point: options.to,
    time: options.arrive ?? new Date().toISOString(),
  };
}

/**
 * Resolves the mutually exclusive --from/--to flags for the fast endpoints,
 * which have no departure or arrival time (they always use a pre-computed
 * arrival time period).
 */
export function resolveUntimedSearch<Point>(
  options: { from?: Point; to?: Point },
  ctx: z.core.$RefinementCtx,
): UntimedSearch<Point> | undefined {
  if (options.from !== undefined && options.to !== undefined) {
    ctx.addIssue({
      code: "custom",
      message: "options --from and --to are mutually exclusive",
    });
    return undefined;
  }
  if (options.from !== undefined) {
    return { direction: "departure", point: options.from };
  }
  if (options.to !== undefined) {
    return { direction: "arrival", point: options.to };
  }
  ctx.addIssue({
    code: "custom",
    message: "either --from or --to is required",
  });
  return undefined;
}
