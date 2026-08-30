import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import {
  geohash,
  geohashFast,
  h3,
  h3Fast,
} from "@traveltime-client/generated/client.ts";
import {
  GeohashBody,
  geohashBodyDepartureSearchesItemTravelTimeMax,
} from "@traveltime-client/generated/schemas/geohashBody.zod.ts";
import {
  GeohashFastBody,
  geohashFastBodyArrivalSearchesOneToManyItemTravelTimeMax,
} from "@traveltime-client/generated/schemas/geohashFastBody.zod.ts";
import {
  H3Body,
  h3BodyDepartureSearchesItemTravelTimeMax,
} from "@traveltime-client/generated/schemas/h3Body.zod.ts";
import {
  H3FastBody,
  h3FastBodyArrivalSearchesOneToManyItemTravelTimeMax,
} from "@traveltime-client/generated/schemas/h3FastBody.zod.ts";
import { RequestGeohashProperty } from "@traveltime-client/generated/schemas/requestGeohashProperty.zod.ts";
import { RequestGeohashResolution } from "@traveltime-client/generated/schemas/requestGeohashResolution.zod.ts";
import { RequestH3Property } from "@traveltime-client/generated/schemas/requestH3Property.zod.ts";
import { RequestH3Resolution } from "@traveltime-client/generated/schemas/requestH3Resolution.zod.ts";
import { ENV_HELP, envSchema, EXIT_CODES_HELP } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  fastModes,
  fullModes,
  pointValue,
  repeatableOption,
  requireAll,
  resolveTimedSearch,
  resolveUntimedSearch,
  type SearchPoint,
  stringOption,
  type TimedSearch,
  timeValue,
  travelTimeHelp,
  travelTimeValue,
  type UntimedSearch,
} from "../lib/options.ts";

// Each grid endpoint comes in two flavours: a live search at a clock time the
// user gives, and one served from data pre-computed for a fixed arrival time
// period, which therefore takes no time at all. Travel time caps come from
// the generated schemas (departure and arrival share a cap) so the parsers
// and the help text cannot drift from the specification.
const LIVE_H3_MAX_TRAVEL_TIME = h3BodyDepartureSearchesItemTravelTimeMax;
const LIVE_GEOHASH_MAX_TRAVEL_TIME =
  geohashBodyDepartureSearchesItemTravelTimeMax;
const PRECOMPUTED_H3_MAX_TRAVEL_TIME =
  h3FastBodyArrivalSearchesOneToManyItemTravelTimeMax;
const PRECOMPUTED_GEOHASH_MAX_TRAVEL_TIME =
  geohashFastBodyArrivalSearchesOneToManyItemTravelTimeMax;

type PointSchema = z.ZodType<SearchPoint, string>;
type TextSchema = z.ZodType<string, string>;

interface GridOptions<Mode extends string> {
  from?: SearchPoint;
  to?: SearchPoint;
  resolution?: string;
  "travel-time"?: number;
  mode?: Mode;
  depart?: string;
  arrive?: string;
  property: string[];
}

/** A grid request, once the endpoint's own resolver has settled the search. */
interface GridRequest<Search> {
  search: Search;
  resolution: string;
  travelTime: number;
  mode: string;
  properties: string[];
}

function gridShape(
  pointSchema: PointSchema,
  resolutionSchema: TextSchema,
  propertySchema: TextSchema,
  travelTimeMax: number,
) {
  return {
    from: stringOption("from").pipe(pointSchema.optional()),
    to: stringOption("to").pipe(pointSchema.optional()),
    resolution: stringOption("resolution").pipe(resolutionSchema.optional()),
    "travel-time": stringOption("travel-time").pipe(
      travelTimeValue(travelTimeMax).optional(),
    ),
    property: repeatableOption("property").pipe(
      z.array(propertySchema),
    ),
  };
}

/**
 * Everything both flavours share: whatever the search resolved to, the
 * options every grid endpoint requires, and the mean-by-default statistics.
 */
function gridRequest<Mode extends string, Search>(
  options: GridOptions<Mode>,
  ctx: z.core.$RefinementCtx,
  search: Search | undefined,
) {
  const complete = requireAll(options, ctx, [
    "resolution",
    "travel-time",
    "mode",
  ]);
  if (search === undefined || !complete) {
    return z.NEVER;
  }
  return {
    search,
    resolution: options.resolution,
    travelTime: options["travel-time"],
    mode: options.mode,
    properties: options.property.length > 0 ? options.property : ["mean"],
  };
}

const noPositionals = z.tuple([], {
  error: "this command takes no positional arguments",
});

function liveArgsSchema(
  pointSchema: PointSchema,
  resolutionSchema: TextSchema,
  propertySchema: TextSchema,
  travelTimeMax: number,
) {
  return z
    .object({
      options: z.strictObject({
        ...gridShape(
          pointSchema,
          resolutionSchema,
          propertySchema,
          travelTimeMax,
        ),
        mode: stringOption("mode").pipe(fullModes.optional()),
        depart: stringOption("depart").pipe(timeValue.optional()),
        arrive: stringOption("arrive").pipe(timeValue.optional()),
      }),
      positionals: noPositionals,
    })
    .transform(({ options }, ctx) =>
      gridRequest(options, ctx, resolveTimedSearch(options, ctx))
    );
}

function precomputedArgsSchema(
  pointSchema: PointSchema,
  resolutionSchema: TextSchema,
  propertySchema: TextSchema,
  travelTimeMax: number,
) {
  return z
    .object({
      options: z.strictObject({
        ...gridShape(
          pointSchema,
          resolutionSchema,
          propertySchema,
          travelTimeMax,
        ),
        mode: stringOption("mode").pipe(fastModes.optional()),
      }),
      positionals: noPositionals,
    })
    .transform(({ options }, ctx) =>
      gridRequest(options, ctx, resolveUntimedSearch(options, ctx))
    );
}

const h3ArgsSchema = liveArgsSchema(
  pointValue("h3_centroid"),
  RequestH3Resolution,
  RequestH3Property,
  LIVE_H3_MAX_TRAVEL_TIME,
);
const geohashArgsSchema = liveArgsSchema(
  pointValue("geohash_centroid"),
  RequestGeohashResolution,
  RequestGeohashProperty,
  LIVE_GEOHASH_MAX_TRAVEL_TIME,
);
const h3FastArgsSchema = precomputedArgsSchema(
  pointValue("h3_centroid"),
  RequestH3Resolution,
  RequestH3Property,
  PRECOMPUTED_H3_MAX_TRAVEL_TIME,
);
const geohashFastArgsSchema = precomputedArgsSchema(
  pointValue("geohash_centroid"),
  RequestGeohashResolution,
  RequestGeohashProperty,
  PRECOMPUTED_GEOHASH_MAX_TRAVEL_TIME,
);

function buildLiveBody(
  { search, ...args }: GridRequest<TimedSearch<SearchPoint>>,
  commandName: string,
) {
  const grid = { resolution: args.resolution, properties: args.properties };
  const searchBody = {
    id: commandName,
    coords: search.point,
    transportation: { type: args.mode },
    travel_time: args.travelTime,
  };
  return search.direction === "departure"
    ? {
      ...grid,
      departure_searches: [{ ...searchBody, departure_time: search.time }],
    }
    : {
      ...grid,
      arrival_searches: [{ ...searchBody, arrival_time: search.time }],
    };
}

function buildPrecomputedBody(
  { search, ...args }: GridRequest<UntimedSearch<SearchPoint>>,
  commandName: string,
) {
  const searches = [{
    id: commandName,
    coords: search.point,
    transportation: { type: args.mode },
    travel_time: args.travelTime,
    arrival_time_period: "weekday_morning" as const,
  }];
  return {
    resolution: args.resolution,
    properties: args.properties,
    arrival_searches: search.direction === "departure"
      ? { one_to_many: searches }
      : { many_to_one: searches },
  };
}

function precomputedOptions(
  cellKind: string,
  resolutions: readonly string[],
  travelTimeMax: number,
) {
  return {
    from: {
      aliases: ["f"],
      value: "<lat,lng | cell>",
      description:
        `Departure point as coordinates or ${cellKind} cell; cells reachable from here`,
    },
    to: {
      aliases: ["t"],
      value: "<lat,lng | cell>",
      description:
        `Arrival point as coordinates or ${cellKind} cell; cells this can be reached from`,
    },
    resolution: {
      value: "<level>",
      description: `${cellKind} resolution (${resolutions[0]} to ${
        resolutions[resolutions.length - 1]
      })`,
    },
    "travel-time": {
      value: "<duration>",
      description: travelTimeHelp(travelTimeMax),
    },
    mode: {
      aliases: ["m"],
      value: "<mode>",
      description: `One of ${fastModes.options.join(", ")}`,
    },
    property: {
      aliases: ["p"],
      value: "<name>",
      description: "Cell statistic (min, max, mean); repeatable, default mean",
    },
  } as const;
}

function liveOptions(
  cellKind: string,
  resolutions: readonly string[],
  travelTimeMax: number,
) {
  return {
    ...precomputedOptions(cellKind, resolutions, travelTimeMax),
    mode: {
      aliases: ["m"],
      value: "<mode>",
      description:
        "Transport mode, e.g. walking, public_transport, driving, cycling",
    },
    depart: {
      aliases: ["d"],
      value: "<time>",
      description: 'Departure time: "now" or ISO 8601 (with --from)',
    },
    arrive: {
      aliases: ["a"],
      value: "<time>",
      description: 'Arrival time: "now" or ISO 8601 (with --to)',
    },
  } as const;
}

export const h3Command = {
  description: "Travel times to H3 grid cells within a catchment area (h3)",
  options: liveOptions(
    "H3",
    RequestH3Resolution.options,
    LIVE_H3_MAX_TRAVEL_TIME,
  ),
  help: `Calculates min/max/mean travel times for every H3 cell reachable within
--travel-time of a point. --from and --to accept either <lat,lng>
coordinates or an H3 cell index whose centroid is used. Without --depart or
--arrive the search uses the current time. Higher resolutions limit the
maximum travel time; see https://docs.traveltime.com/api/reference/h3.

Example:
  traveltime h3 --from 51.507,-0.128 --mode public_transport \\
      --travel-time 30m --resolution 8 --property mean --property max

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema: h3ArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(H3Body, buildLiveBody(args, "h3"));
    await writeJson(
      stdout,
      await callApi(() => h3(body, { signal }, fetchFn)),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof h3ArgsSchema, typeof envSchema>;

export const h3FastCommand = {
  description: "Travel times to H3 grid cells from pre-computed data (h3/fast)",
  options: precomputedOptions(
    "H3",
    RequestH3Resolution.options,
    PRECOMPUTED_H3_MAX_TRAVEL_TIME,
  ),
  help: `Like h3, but served from pre-computed data. Searches always use the
"weekday_morning" arrival time period instead of a clock time. --from builds
a one_to_many search; --to builds a many_to_one search. See
https://docs.traveltime.com/api/reference/h3-fast.

Example:
  traveltime h3-fast --to 51.507,-0.128 --mode public_transport \\
      --travel-time 45m --resolution 8

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema: h3FastArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      H3FastBody,
      buildPrecomputedBody(args, "h3-fast"),
    );
    await writeJson(
      stdout,
      await callApi(() => h3Fast(body, { signal }, fetchFn)),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof h3FastArgsSchema, typeof envSchema>;

export const geohashCommand = {
  description:
    "Travel times to geohash grid cells within a catchment area (geohash)",
  options: liveOptions(
    "geohash",
    RequestGeohashResolution.options,
    LIVE_GEOHASH_MAX_TRAVEL_TIME,
  ),
  help: `Calculates min/max/mean travel times for every geohash cell reachable
within --travel-time of a point. --from and --to accept either <lat,lng>
coordinates or a geohash whose centroid is used. Without --depart or
--arrive the search uses the current time. See
https://docs.traveltime.com/api/reference/geohash.

Example:
  traveltime geohash --from 51.507,-0.128 --mode driving \\
      --travel-time 30m --resolution 5

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema: geohashArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(GeohashBody, buildLiveBody(args, "geohash"));
    await writeJson(
      stdout,
      await callApi(() => geohash(body, { signal }, fetchFn)),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof geohashArgsSchema, typeof envSchema>;

export const geohashFastCommand = {
  description:
    "Travel times to geohash grid cells from pre-computed data (geohash/fast)",
  options: precomputedOptions(
    "geohash",
    RequestGeohashResolution.options,
    PRECOMPUTED_GEOHASH_MAX_TRAVEL_TIME,
  ),
  help:
    `Like geohash, but served from pre-computed data. Searches always use the
"weekday_morning" arrival time period instead of a clock time. --from builds
a one_to_many search; --to builds a many_to_one search. See
https://docs.traveltime.com/api/reference/geohash-fast.

Example:
  traveltime geohash-fast --to 51.507,-0.128 --mode public_transport \\
      --travel-time 45m --resolution 5

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema: geohashFastArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      GeohashFastBody,
      buildPrecomputedBody(args, "geohash-fast"),
    );
    await writeJson(
      stdout,
      await callApi(() => geohashFast(body, { signal }, fetchFn)),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof geohashFastArgsSchema, typeof envSchema>;
