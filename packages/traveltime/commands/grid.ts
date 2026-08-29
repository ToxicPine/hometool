import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import {
  geohash,
  geohashFast,
  h3,
  h3Fast,
} from "../../../clients/traveltime/generated/client.ts";
import { GeohashBody } from "../../../clients/traveltime/generated/schemas/geohashBody.zod.ts";
import { GeohashFastBody } from "../../../clients/traveltime/generated/schemas/geohashFastBody.zod.ts";
import { H3Body } from "../../../clients/traveltime/generated/schemas/h3Body.zod.ts";
import { H3FastBody } from "../../../clients/traveltime/generated/schemas/h3FastBody.zod.ts";
import { RequestGeohashProperty } from "../../../clients/traveltime/generated/schemas/requestGeohashProperty.zod.ts";
import { RequestGeohashResolution } from "../../../clients/traveltime/generated/schemas/requestGeohashResolution.zod.ts";
import { RequestH3Property } from "../../../clients/traveltime/generated/schemas/requestH3Property.zod.ts";
import { RequestH3Resolution } from "../../../clients/traveltime/generated/schemas/requestH3Resolution.zod.ts";
import { ENV_HELP, envSchema } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { readRequestBody, writeJson } from "../lib/io.ts";
import {
  fastModes,
  fullModes,
  pointValue,
  rejectWithRequest,
  repeatableOption,
  resolveDirection,
  resolvePoint,
  stringOption,
  timeValue,
  travelTimeValue,
} from "../lib/options.ts";

type Point = Record<string, unknown>;
type PointSchema = z.ZodType<Point, string>;

interface GridOptions {
  from?: Point;
  to?: Point;
  resolution?: string;
  "travel-time"?: number;
  depart?: string;
  arrive?: string;
  property: string[];
  request?: string;
}

interface SlowGridOptions extends GridOptions {
  mode?: z.output<typeof fullModes>;
}

interface FastGridOptions extends GridOptions {
  mode?: z.output<typeof fastModes>;
}

function gridShape(
  pointSchema: PointSchema,
  resolutionSchema: z.ZodType<string, string>,
  propertySchema: z.ZodType<string, string>,
  travelTimeMax: number,
) {
  return {
    from: stringOption("--from (-f)").pipe(pointSchema.optional()),
    to: stringOption("--to (-t)").pipe(pointSchema.optional()),
    resolution: stringOption("--resolution").pipe(resolutionSchema.optional()),
    "travel-time": stringOption("--travel-time").pipe(
      travelTimeValue(travelTimeMax).optional(),
    ),
    property: repeatableOption("--property (-p)").pipe(
      z.array(propertySchema),
    ),
    request: stringOption("--request (-r)"),
  };
}

function requireCore(
  options: GridOptions,
  ctx: z.core.$RefinementCtx,
): boolean {
  let complete = true;
  if (options.resolution === undefined) {
    ctx.addIssue({
      code: "custom",
      message: "missing required option --resolution",
    });
    complete = false;
  }
  if (options["travel-time"] === undefined) {
    ctx.addIssue({
      code: "custom",
      message: "missing required option --travel-time",
    });
    complete = false;
  }
  return complete;
}

function transformSlow(options: SlowGridOptions, ctx: z.core.$RefinementCtx) {
  if (options.request !== undefined) {
    if (
      !rejectWithRequest(ctx, [
        ["--from", options.from !== undefined],
        ["--to", options.to !== undefined],
        ["--resolution", options.resolution !== undefined],
        ["--travel-time", options["travel-time"] !== undefined],
        ["--mode", options.mode !== undefined],
        ["--depart", options.depart !== undefined],
        ["--arrive", options.arrive !== undefined],
        ["--property", options.property.length > 0],
      ])
    ) {
      return z.NEVER;
    }
    return { kind: "request" as const, source: options.request };
  }
  const search = resolveDirection(options, ctx);
  const complete = requireCore(options, ctx);
  if (options.mode === undefined) {
    ctx.addIssue({ code: "custom", message: "missing required option --mode" });
  }
  if (
    search === undefined || !complete || options.mode === undefined ||
    options.resolution === undefined || options["travel-time"] === undefined
  ) {
    return z.NEVER;
  }
  return {
    kind: "search" as const,
    search,
    resolution: options.resolution,
    travelTime: options["travel-time"],
    mode: options.mode,
    properties: options.property.length > 0 ? options.property : ["mean"],
  };
}

function transformFast(options: FastGridOptions, ctx: z.core.$RefinementCtx) {
  if (options.request !== undefined) {
    if (
      !rejectWithRequest(ctx, [
        ["--from", options.from !== undefined],
        ["--to", options.to !== undefined],
        ["--resolution", options.resolution !== undefined],
        ["--travel-time", options["travel-time"] !== undefined],
        ["--mode", options.mode !== undefined],
        ["--property", options.property.length > 0],
      ])
    ) {
      return z.NEVER;
    }
    return { kind: "request" as const, source: options.request };
  }
  const search = resolvePoint(options, ctx);
  const complete = requireCore(options, ctx);
  if (options.mode === undefined) {
    ctx.addIssue({ code: "custom", message: "missing required option --mode" });
  }
  if (
    search === undefined || !complete || options.mode === undefined ||
    options.resolution === undefined || options["travel-time"] === undefined
  ) {
    return z.NEVER;
  }
  return {
    kind: "search" as const,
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

function slowArgsSchema(
  pointSchema: PointSchema,
  resolutionSchema: z.ZodType<string, string>,
  propertySchema: z.ZodType<string, string>,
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
        mode: stringOption("--mode (-m)").pipe(fullModes.optional()),
        depart: stringOption("--depart (-d)").pipe(timeValue.optional()),
        arrive: stringOption("--arrive (-a)").pipe(timeValue.optional()),
      }),
      positionals: noPositionals,
    })
    .transform(({ options }, ctx) => transformSlow(options, ctx));
}

function fastArgsSchema(
  pointSchema: PointSchema,
  resolutionSchema: z.ZodType<string, string>,
  propertySchema: z.ZodType<string, string>,
) {
  return z
    .object({
      options: z.strictObject({
        ...gridShape(pointSchema, resolutionSchema, propertySchema, 10800),
        mode: stringOption("--mode (-m)").pipe(fastModes.optional()),
      }),
      positionals: noPositionals,
    })
    .transform(({ options }, ctx) => transformFast(options, ctx));
}

const h3ArgsSchema = slowArgsSchema(
  pointValue("h3_centroid"),
  RequestH3Resolution,
  RequestH3Property,
  36000,
);
const geohashArgsSchema = slowArgsSchema(
  pointValue("geohash_centroid"),
  RequestGeohashResolution,
  RequestGeohashProperty,
  14400,
);
const h3FastArgsSchema = fastArgsSchema(
  pointValue("h3_centroid"),
  RequestH3Resolution,
  RequestH3Property,
);
const geohashFastArgsSchema = fastArgsSchema(
  pointValue("geohash_centroid"),
  RequestGeohashResolution,
  RequestGeohashProperty,
);

function buildSlowBody(
  args: Extract<ReturnType<typeof transformSlow>, { kind: "search" }>,
  commandName: string,
): Record<string, unknown> {
  const search = {
    id: commandName,
    coords: args.search.point,
    transportation: { type: args.mode },
    travel_time: args.travelTime,
    [args.search.direction === "departure" ? "departure_time" : "arrival_time"]:
      args.search.time,
  };
  return {
    resolution: args.resolution,
    properties: args.properties,
    ...(args.search.direction === "departure"
      ? { departure_searches: [search] }
      : { arrival_searches: [search] }),
  };
}

function buildFastBody(
  args: Extract<ReturnType<typeof transformFast>, { kind: "search" }>,
  commandName: string,
): Record<string, unknown> {
  return {
    resolution: args.resolution,
    properties: args.properties,
    arrival_searches: {
      [args.search.direction === "departure" ? "one_to_many" : "many_to_one"]: [
        {
          id: commandName,
          coords: args.search.point,
          transportation: { type: args.mode },
          travel_time: args.travelTime,
          arrival_time_period: "weekday_morning",
        },
      ],
    },
  };
}

function slowOptions(
  cellKind: string,
  resolutions: readonly string[],
  maxHours: number,
) {
  return {
    from: {
      value: "<lat,lng | cell>",
      description:
        `Departure point as coordinates or ${cellKind} cell; cells reachable from here`,
    },
    to: {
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
      description:
        `Maximum travel time (60s to ${maxHours}h), e.g. 1800, 45m or 2h`,
    },
    mode: {
      value: "<mode>",
      description:
        "Transport mode, e.g. walking, public_transport, driving, cycling",
    },
    depart: {
      value: "<time>",
      description: 'Departure time: "now" or ISO 8601 (with --from)',
    },
    arrive: {
      value: "<time>",
      description: 'Arrival time: "now" or ISO 8601 (with --to)',
    },
    property: {
      value: "<name>",
      description: "Cell statistic (min, max, mean); repeatable, default mean",
    },
  } as const;
}

function fastOptions(cellKind: string, resolutions: readonly string[]) {
  return {
    from: {
      value: "<lat,lng | cell>",
      description:
        `Departure point as coordinates or ${cellKind} cell; cells reachable from here`,
    },
    to: {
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
      description: "Maximum travel time (60s to 3h), e.g. 1800, 45m or 2h",
    },
    mode: {
      value: "<mode>",
      description: `One of ${fastModes.options.join(", ")}`,
    },
    property: {
      value: "<name>",
      description: "Cell statistic (min, max, mean); repeatable, default mean",
    },
  } as const;
}

const requestOption = (endpoint: string) => ({
  value: "<file>",
  description: `Full ${endpoint} request body as JSON; "-" reads stdin`,
});

const slowAliases = {
  f: "from",
  t: "to",
  m: "mode",
  d: "depart",
  a: "arrive",
  p: "property",
  r: "request",
} as const;

const fastAliases = {
  f: "from",
  t: "to",
  m: "mode",
  p: "property",
  r: "request",
} as const;

const commonHelpNotes =
  `Note: write --from=<lat,lng> (equals form) when the latitude is negative.

${ENV_HELP}`;

export const h3Command = {
  description: "Travel times to H3 grid cells within a catchment area (h3)",
  options: {
    ...slowOptions("H3", RequestH3Resolution.options, 10),
    request: requestOption("h3"),
  },
  optionAliases: slowAliases,
  help: `Calculates min/max/mean travel times for every H3 cell reachable within
--travel-time of a point. --from and --to accept either <lat,lng>
coordinates or an H3 cell index whose centroid is used. Without --depart or
--arrive the search uses the current time. Higher resolutions limit the
maximum travel time; see
https://docs.traveltime.com/api/reference/h3 for limits and the --request
body format (which also supports unions, intersections and ranges).

Example:
  traveltime h3 --from 51.507,-0.128 --mode public_transport \\
      --travel-time 30m --resolution 8 --property mean --property max

${commonHelpNotes}`,
  argsSchema: h3ArgsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      H3Body,
      args.kind === "request"
        ? await readRequestBody(args.source, stdin, signal)
        : buildSlowBody(args, "h3"),
    );
    await writeJson(stdout, await callApi(() => h3(body, { signal }, fetchFn)));
  },
} satisfies CommandDescriptor<typeof h3ArgsSchema, typeof envSchema>;

export const h3FastCommand = {
  description: "Travel times to H3 grid cells from pre-computed data (h3/fast)",
  options: {
    ...fastOptions("H3", RequestH3Resolution.options),
    request: requestOption("h3/fast"),
  },
  optionAliases: fastAliases,
  help: `Like h3, but served from pre-computed data. Searches always use the
"weekday_morning" arrival time period instead of a clock time. --from builds
a one_to_many search; --to builds a many_to_one search. See
https://docs.traveltime.com/api/reference/h3-fast for limits and the
--request body format.

Example:
  traveltime h3-fast --to 51.507,-0.128 --mode public_transport \\
      --travel-time 45m --resolution 8

${commonHelpNotes}`,
  argsSchema: h3FastArgsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      H3FastBody,
      args.kind === "request"
        ? await readRequestBody(args.source, stdin, signal)
        : buildFastBody(args, "h3-fast"),
    );
    await writeJson(
      stdout,
      await callApi(() => h3Fast(body, { signal }, fetchFn)),
    );
  },
} satisfies CommandDescriptor<typeof h3FastArgsSchema, typeof envSchema>;

export const geohashCommand = {
  description:
    "Travel times to geohash grid cells within a catchment area (geohash)",
  options: {
    ...slowOptions("geohash", RequestGeohashResolution.options, 4),
    request: requestOption("geohash"),
  },
  optionAliases: slowAliases,
  help: `Calculates min/max/mean travel times for every geohash cell reachable
within --travel-time of a point. --from and --to accept either <lat,lng>
coordinates or a geohash whose centroid is used. Without --depart or
--arrive the search uses the current time. See
https://docs.traveltime.com/api/reference/geohash for limits and the
--request body format (which also supports unions, intersections and ranges).

Example:
  traveltime geohash --from 51.507,-0.128 --mode driving \\
      --travel-time 30m --resolution 5

${commonHelpNotes}`,
  argsSchema: geohashArgsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      GeohashBody,
      args.kind === "request"
        ? await readRequestBody(args.source, stdin, signal)
        : buildSlowBody(args, "geohash"),
    );
    await writeJson(
      stdout,
      await callApi(() => geohash(body, { signal }, fetchFn)),
    );
  },
} satisfies CommandDescriptor<typeof geohashArgsSchema, typeof envSchema>;

export const geohashFastCommand = {
  description:
    "Travel times to geohash grid cells from pre-computed data (geohash/fast)",
  options: {
    ...fastOptions("geohash", RequestGeohashResolution.options),
    request: requestOption("geohash/fast"),
  },
  optionAliases: fastAliases,
  help:
    `Like geohash, but served from pre-computed data. Searches always use the
"weekday_morning" arrival time period instead of a clock time. --from builds
a one_to_many search; --to builds a many_to_one search. See
https://docs.traveltime.com/api/reference/geohash-fast for limits and the
--request body format.

Example:
  traveltime geohash-fast --to 51.507,-0.128 --mode public_transport \\
      --travel-time 45m --resolution 5

${commonHelpNotes}`,
  argsSchema: geohashFastArgsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      GeohashFastBody,
      args.kind === "request"
        ? await readRequestBody(args.source, stdin, signal)
        : buildFastBody(args, "geohash-fast"),
    );
    await writeJson(
      stdout,
      await callApi(() => geohashFast(body, { signal }, fetchFn)),
    );
  },
} satisfies CommandDescriptor<typeof geohashFastArgsSchema, typeof envSchema>;
