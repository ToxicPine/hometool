import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import {
  timeFilterPostcodeDistricts,
  timeFilterPostcodes,
  timeFilterPostcodeSectors,
} from "../../../clients/traveltime/generated/client.ts";
import { RequestTimeFilterPostcodeDistrictsProperty } from "../../../clients/traveltime/generated/schemas/requestTimeFilterPostcodeDistrictsProperty.zod.ts";
import { RequestTimeFilterPostcodesProperty } from "../../../clients/traveltime/generated/schemas/requestTimeFilterPostcodesProperty.zod.ts";
import { TimeFilterPostcodeDistrictsBody } from "../../../clients/traveltime/generated/schemas/timeFilterPostcodeDistrictsBody.zod.ts";
import { TimeFilterPostcodesBody } from "../../../clients/traveltime/generated/schemas/timeFilterPostcodesBody.zod.ts";
import { TimeFilterPostcodeSectorsBody } from "../../../clients/traveltime/generated/schemas/timeFilterPostcodeSectorsBody.zod.ts";
import { ENV_HELP, envSchema } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { readRequestBody, writeJson } from "../lib/io.ts";
import {
  coordsValue,
  fullModes,
  rejectWithRequest,
  repeatableOption,
  resolveDirection,
  stringOption,
  thresholdValue,
  timeValue,
  travelTimeValue,
} from "../lib/options.ts";

function commonShape(propertySchema: z.ZodType<string, string>) {
  return {
    from: stringOption("--from (-f)").pipe(coordsValue.optional()),
    to: stringOption("--to (-t)").pipe(coordsValue.optional()),
    "travel-time": stringOption("--travel-time").pipe(
      travelTimeValue(14400).optional(),
    ),
    mode: stringOption("--mode (-m)").pipe(fullModes.optional()),
    depart: stringOption("--depart (-d)").pipe(timeValue.optional()),
    arrive: stringOption("--arrive (-a)").pipe(timeValue.optional()),
    property: repeatableOption("--property (-p)").pipe(
      z.array(propertySchema),
    ),
    request: stringOption("--request (-r)"),
  };
}

interface CommonOptions {
  from?: { lat: number; lng: number };
  to?: { lat: number; lng: number };
  "travel-time"?: number;
  mode?: z.output<typeof fullModes>;
  depart?: string;
  arrive?: string;
  property: string[];
  request?: string;
  threshold?: number;
}

function transformCommon(options: CommonOptions, ctx: z.core.$RefinementCtx) {
  if (options.request !== undefined) {
    if (
      !rejectWithRequest(ctx, [
        ["--from", options.from !== undefined],
        ["--to", options.to !== undefined],
        ["--travel-time", options["travel-time"] !== undefined],
        ["--mode", options.mode !== undefined],
        ["--depart", options.depart !== undefined],
        ["--arrive", options.arrive !== undefined],
        ["--property", options.property.length > 0],
        ["--threshold", options.threshold !== undefined],
      ])
    ) {
      return z.NEVER;
    }
    return { kind: "request" as const, source: options.request };
  }
  const search = resolveDirection(options, ctx);
  if (options["travel-time"] === undefined) {
    ctx.addIssue({
      code: "custom",
      message: "missing required option --travel-time",
    });
  }
  if (options.mode === undefined) {
    ctx.addIssue({ code: "custom", message: "missing required option --mode" });
  }
  if (
    search === undefined || options["travel-time"] === undefined ||
    options.mode === undefined
  ) {
    return z.NEVER;
  }
  return {
    kind: "search" as const,
    search,
    travelTime: options["travel-time"],
    mode: options.mode,
    properties: options.property,
    threshold: options.threshold,
  };
}

const noPositionals = z.tuple([], {
  error: "this command takes no positional arguments",
});

const postcodesArgsSchema = z
  .object({
    options: z.strictObject(commonShape(RequestTimeFilterPostcodesProperty)),
    positionals: noPositionals,
  })
  .transform(({ options }, ctx) => transformCommon(options, ctx));

const districtSectorArgsSchema = z
  .object({
    options: z.strictObject({
      ...commonShape(RequestTimeFilterPostcodeDistrictsProperty),
      threshold: stringOption("--threshold").pipe(thresholdValue.optional()),
    }),
    positionals: noPositionals,
  })
  .transform(({ options }, ctx) => transformCommon(options, ctx));

type SearchArgs = Extract<
  ReturnType<typeof transformCommon>,
  { kind: "search" }
>;

function buildSearchBody(
  args: SearchArgs,
  commandName: string,
  defaultProperties: readonly string[],
): Record<string, unknown> {
  const search: Record<string, unknown> = {
    id: commandName,
    coords: args.search.point,
    transportation: { type: args.mode },
    travel_time: args.travelTime,
    properties: args.properties.length > 0
      ? args.properties
      : [...defaultProperties],
    [args.search.direction === "departure" ? "departure_time" : "arrival_time"]:
      args.search.time,
  };
  if (args.threshold !== undefined) {
    search.reachable_postcodes_threshold = args.threshold;
  }
  return args.search.direction === "departure"
    ? { departure_searches: [search] }
    : { arrival_searches: [search] };
}

const commonOptions = {
  from: {
    value: "<lat,lng>",
    description: "Departure point; results cover what is reachable from here",
  },
  to: {
    value: "<lat,lng>",
    description: "Arrival point; results cover where this can be reached from",
  },
  "travel-time": {
    value: "<duration>",
    description: "Maximum travel time (60s to 4h), e.g. 1800, 45m or 2h",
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
} as const;

const commonAliases = {
  f: "from",
  t: "to",
  m: "mode",
  d: "depart",
  a: "arrive",
  p: "property",
  r: "request",
} as const;

const commonHelpNotes =
  `Note: write --from=<lat,lng> (equals form) when the latitude is negative.

${ENV_HELP}`;

export const postcodesCommand = {
  description:
    "UK postcodes reachable within a travel time (time-filter/postcodes)",
  options: {
    ...commonOptions,
    property: {
      value: "<name>",
      description: `Result property (${
        RequestTimeFilterPostcodesProperty.options.join(", ")
      }); repeatable, default travel_time`,
    },
    request: {
      value: "<file>",
      description:
        'Full time-filter/postcodes request body as JSON; "-" reads stdin',
    },
  },
  optionAliases: commonAliases,
  help:
    `Lists the UK postcodes reachable within --travel-time of a point (UK only).
Without --depart or --arrive the search uses the current time.

Use --request for multi-search bodies (POST /v4/time-filter/postcodes). See
https://docs.traveltime.com/api/reference/postcode-search for the body format.

Example:
  traveltime postcodes --from 51.507,-0.128 --mode public_transport --travel-time 20m

${commonHelpNotes}`,
  argsSchema: postcodesArgsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      TimeFilterPostcodesBody,
      args.kind === "request"
        ? await readRequestBody(args.source, stdin, signal)
        : buildSearchBody(args, "postcodes", ["travel_time"]),
    );
    await writeJson(
      stdout,
      await callApi(() => timeFilterPostcodes(body, { signal }, fetchFn)),
    );
  },
} satisfies CommandDescriptor<typeof postcodesArgsSchema, typeof envSchema>;

const districtSectorOptions = {
  ...commonOptions,
  property: {
    value: "<name>",
    description: `Result property (${
      RequestTimeFilterPostcodeDistrictsProperty.options.join(", ")
    }); repeatable, default coverage`,
  },
  threshold: {
    value: "<share>",
    description:
      "Share (0 to 1) of postcodes that must be reachable to count; default 0.1",
  },
} as const;

export const postcodeDistrictsCommand = {
  description:
    "UK postcode districts reachable within a travel time (time-filter/postcode-districts)",
  options: {
    ...districtSectorOptions,
    request: {
      value: "<file>",
      description:
        'Full time-filter/postcode-districts request body as JSON; "-" reads stdin',
    },
  },
  optionAliases: commonAliases,
  help:
    `Lists the UK postcode districts (e.g. SE1) where at least --threshold of
postcodes are reachable within --travel-time of a point (UK only). Without
--depart or --arrive the search uses the current time.

Use --request for multi-search bodies (POST /v4/time-filter/postcode-districts).
See https://docs.traveltime.com/api/reference/postcode-district-filter for the
body format.

Example:
  traveltime postcode-districts --from 51.507,-0.128 --mode driving \\
      --travel-time 30m --threshold 0.25 --property coverage --property travel_time_all

${commonHelpNotes}`,
  argsSchema: districtSectorArgsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      TimeFilterPostcodeDistrictsBody,
      args.kind === "request"
        ? await readRequestBody(args.source, stdin, signal)
        : buildSearchBody(
          { ...args, threshold: args.threshold ?? 0.1 },
          "postcode-districts",
          ["coverage"],
        ),
    );
    await writeJson(
      stdout,
      await callApi(() =>
        timeFilterPostcodeDistricts(body, { signal }, fetchFn)
      ),
    );
  },
} satisfies CommandDescriptor<
  typeof districtSectorArgsSchema,
  typeof envSchema
>;

export const postcodeSectorsCommand = {
  description:
    "UK postcode sectors reachable within a travel time (time-filter/postcode-sectors)",
  options: {
    ...districtSectorOptions,
    request: {
      value: "<file>",
      description:
        'Full time-filter/postcode-sectors request body as JSON; "-" reads stdin',
    },
  },
  optionAliases: commonAliases,
  help:
    `Lists the UK postcode sectors (e.g. SE1 7) where at least --threshold of
postcodes are reachable within --travel-time of a point (UK only). Without
--depart or --arrive the search uses the current time.

Use --request for multi-search bodies (POST /v4/time-filter/postcode-sectors).
See https://docs.traveltime.com/api/reference/postcode-sector-filter for the
body format.

Example:
  traveltime postcode-sectors --to 51.507,-0.128 --mode public_transport \\
      --travel-time 45m --threshold 0.5

${commonHelpNotes}`,
  argsSchema: districtSectorArgsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      TimeFilterPostcodeSectorsBody,
      args.kind === "request"
        ? await readRequestBody(args.source, stdin, signal)
        : buildSearchBody(
          { ...args, threshold: args.threshold ?? 0.1 },
          "postcode-sectors",
          ["coverage"],
        ),
    );
    await writeJson(
      stdout,
      await callApi(() => timeFilterPostcodeSectors(body, { signal }, fetchFn)),
    );
  },
} satisfies CommandDescriptor<
  typeof districtSectorArgsSchema,
  typeof envSchema
>;
