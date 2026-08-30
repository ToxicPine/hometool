import { z } from "zod";
import { Coords } from "../../../clients/traveltime/generated/schemas/coords.zod.ts";
import { RequestTransportation } from "../../../clients/traveltime/generated/schemas/requestTransportation.zod.ts";
import { RequestTransportationDistanceMap } from "../../../clients/traveltime/generated/schemas/requestTransportationDistanceMap.zod.ts";
import { RequestTransportationFast } from "../../../clients/traveltime/generated/schemas/requestTransportationFast.zod.ts";
import { TimeMapGetParams } from "../../../clients/traveltime/generated/schemas/timeMapGetParams.zod.ts";

// Transportation mode enums, reused from the generated Zod schemas so the CLI
// can never drift from the OpenAPI specification.
export const fullModes = RequestTransportation.shape.type;
export const fastModes = RequestTransportationFast.shape.type;
export const distanceModes = RequestTransportationDistanceMap.shape.type;
export const simpleModes = TimeMapGetParams.shape.type;

/** An option that takes a value and may be given at most once. */
export function stringOption(flag: string) {
  return z
    .array(z.string({ error: `option ${flag} requires a value` }))
    .max(1, { error: `option ${flag} may only be given once` })
    .optional()
    .transform((values) => values?.[0]);
}

/**
 * A switch, given at most once: bare `--flag`, or with an explicit value as
 * `--flag true` / `--flag=false`, so it can be turned off as plainly as on.
 */
export function booleanOption(flag: string) {
  return z
    .array(
      z.unknown().transform((value, ctx) => {
        if (value === true || value === "true") {
          return true;
        }
        if (value === "false") {
          return false;
        }
        ctx.addIssue({
          code: "custom",
          message: `option ${flag} must be true or false`,
        });
        return z.NEVER;
      }),
    )
    .max(1, { error: `option ${flag} may only be given once` })
    .optional()
    .transform((values) => values?.[0] ?? false);
}

/** An option that takes a value and may be repeated. */
export function repeatableOption(flag: string) {
  return z
    .array(z.string({ error: `option ${flag} requires a value` }))
    .optional()
    .transform((values) => values ?? []);
}

function parseNumberPair(text: string): [number, number] | undefined {
  const match = text.match(
    /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/,
  );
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
        message:
          `expected coordinates as <lat>,<lng> (use --flag=<lat>,<lng> for negative latitudes), got "${text}"`,
      });
      return z.NEVER;
    }
    return { lat: pair[0], lng: pair[1] };
  })
  .pipe(Coords);

/**
 * A location for the H3 and geohash endpoints: either "lat,lng" coordinates
 * or a bare cell index, which is sent as the given centroid property.
 */
export function pointValue(centroidKey: "h3_centroid" | "geohash_centroid") {
  return z.string().transform((text, ctx) => {
    if (text.includes(",")) {
      const parsed = coordsValue.safeParse(text);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({ code: "custom", message: issue.message });
        }
        return z.NEVER;
      }
      return parsed.data as Record<string, unknown>;
    }
    if (!/^[0-9a-z]+$/i.test(text)) {
      ctx.addIssue({
        code: "custom",
        message: `expected <lat>,<lng> coordinates or a ${
          centroidKey.replace("_centroid", "")
        } cell index, got "${text}"`,
      });
      return z.NEVER;
    }
    return { [centroidKey]: text } as Record<string, unknown>;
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

/** A travel time bounded to the given endpoint's documented limit. */
export function travelTimeValue(maxSeconds: number) {
  return durationValue.pipe(
    z
      .number()
      .min(60, { error: "travel time must be at least 60 seconds" })
      .max(maxSeconds, {
        error: `travel time may not exceed ${maxSeconds} seconds (${
          maxSeconds / 3600
        } hours) on this endpoint`,
      }),
  );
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

/** "now" or an ISO 8601 timestamp. */
export const timeValue = z
  .string()
  .transform((text) => text === "now" ? new Date().toISOString() : text)
  .pipe(
    z.iso.datetime({
      offset: true,
      local: true,
      error: 'expected "now" or an ISO 8601 time such as 2026-09-01T08:30:00Z',
    }),
  );

/** A whole number, further bounded by the generated schema it is piped into. */
export const integerValue = z.string().transform((text, ctx) => {
  if (!/^\s*\d+\s*$/.test(text)) {
    ctx.addIssue({
      code: "custom",
      message: `expected a whole number, got "${text}"`,
    });
    return z.NEVER;
  }
  return Number(text);
});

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
  const parts = text.split(",").map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) {
    ctx.addIssue({
      code: "custom",
      message:
        `expected bounds as <min-lat>,<min-lng>,<max-lat>,<max-lng>, got "${text}"`,
    });
    return z.NEVER;
  }
  return parts.join(",");
});

export interface DirectedSearch<Point> {
  direction: "departure" | "arrival";
  point: Point;
  time: string;
}

/**
 * Resolves the mutually exclusive --from/--to and --depart/--arrive flags
 * into a single directed search. --depart pairs with --from and --arrive
 * pairs with --to; when no time is given the search defaults to leaving or
 * arriving now.
 */
export function resolveDirection<Point>(
  options: {
    from?: Point;
    to?: Point;
    depart?: string;
    arrive?: string;
  },
  ctx: z.core.$RefinementCtx,
): DirectedSearch<Point> | undefined {
  const issue = (message: string) => ctx.addIssue({ code: "custom", message });
  if (options.from !== undefined && options.to !== undefined) {
    issue("options --from and --to are mutually exclusive");
    return undefined;
  }
  if (options.from === undefined && options.to === undefined) {
    issue("either --from or --to is required (or pass --request)");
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
  return {
    direction: "arrival",
    point: options.to as Point,
    time: options.arrive ?? new Date().toISOString(),
  };
}

/**
 * Resolves the mutually exclusive --from/--to flags for the fast endpoints,
 * which have no departure or arrival time (they always use a pre-computed
 * arrival time period).
 */
export function resolvePoint<Point>(
  options: { from?: Point; to?: Point },
  ctx: z.core.$RefinementCtx,
): { direction: "departure" | "arrival"; point: Point } | undefined {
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
    message: "either --from or --to is required (or pass --request)",
  });
  return undefined;
}

/**
 * Rejects simple-mode flags when --request supplies the full body.
 */
export function rejectWithRequest(
  ctx: z.core.$RefinementCtx,
  flags: ReadonlyArray<readonly [flag: string, present: boolean]>,
): boolean {
  let clean = true;
  for (const [flag, present] of flags) {
    if (present) {
      ctx.addIssue({
        code: "custom",
        message: `option ${flag} cannot be combined with --request`,
      });
      clean = false;
    }
  }
  return clean;
}
