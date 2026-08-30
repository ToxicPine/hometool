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
import { writeJson } from "@hometool/misc/encoding";
import {
  coordsValue,
  fullModes,
  repeatableOption,
  resolveDirection,
  stringOption,
  thresholdValue,
  timeValue,
  travelTimeValue,
} from "../lib/options.ts";

function commonShape(propertySchema: z.ZodType<string, string>) {
  return {
    from: stringOption("from").pipe(coordsValue.optional()),
    to: stringOption("to").pipe(coordsValue.optional()),
    "travel-time": stringOption("travel-time").pipe(
      travelTimeValue(14400).optional(),
    ),
    mode: stringOption("mode").pipe(fullModes.optional()),
    depart: stringOption("depart").pipe(timeValue.optional()),
    arrive: stringOption("arrive").pipe(timeValue.optional()),
    property: repeatableOption("property").pipe(
      z.array(propertySchema),
    ),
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
  threshold?: number;
}

function transformCommon(options: CommonOptions, ctx: z.core.$RefinementCtx) {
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
      threshold: stringOption("threshold").pipe(thresholdValue.optional()),
    }),
    positionals: noPositionals,
  })
  .transform(({ options }, ctx) => transformCommon(options, ctx));

type SearchArgs = ReturnType<typeof transformCommon>;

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
    aliases: ["f"],
    value: "<lat,lng>",
    description: "Departure point; results cover what is reachable from here",
  },
  to: {
    aliases: ["t"],
    value: "<lat,lng>",
    description: "Arrival point; results cover where this can be reached from",
  },
  "travel-time": {
    value: "<duration>",
    description: "Maximum travel time (60s to 4h), e.g. 1800, 45m or 2h",
  },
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

const commonHelpNotes =
  `Note: write --from=<lat,lng> (equals form) when the latitude is negative.

${ENV_HELP}`;

export const postcodesCommand = {
  description:
    "UK postcodes reachable within a travel time (time-filter/postcodes)",
  options: {
    ...commonOptions,
    property: {
      aliases: ["p"],
      value: "<name>",
      description: `Result property (${
        RequestTimeFilterPostcodesProperty.options.join(", ")
      }); repeatable, default travel_time`,
    },
  },
  help:
    `Lists the UK postcodes reachable within --travel-time of a point (UK only).
Without --depart or --arrive the search uses the current time.

Uses POST /v4/time-filter/postcodes. See
https://docs.traveltime.com/api/reference/postcode-search.

Example:
  traveltime postcodes --from 51.507,-0.128 --mode public_transport --travel-time 20m

${commonHelpNotes}`,
  argsSchema: postcodesArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      TimeFilterPostcodesBody,
      buildSearchBody(args, "postcodes", ["travel_time"]),
    );
    await writeJson(
      stdout,
      await callApi(() => timeFilterPostcodes(body, { signal }, fetchFn)),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof postcodesArgsSchema, typeof envSchema>;

const districtSectorOptions = {
  ...commonOptions,
  property: {
    aliases: ["p"],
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
  options: districtSectorOptions,
  help:
    `Lists the UK postcode districts (e.g. SE1) where at least --threshold of
postcodes are reachable within --travel-time of a point (UK only). Without
--depart or --arrive the search uses the current time.

Uses POST /v4/time-filter/postcode-districts. See
https://docs.traveltime.com/api/reference/postcode-district-filter.

Example:
  traveltime postcode-districts --from 51.507,-0.128 --mode driving \\
      --travel-time 30m --threshold 0.25 --property coverage --property travel_time_all

${commonHelpNotes}`,
  argsSchema: districtSectorArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      TimeFilterPostcodeDistrictsBody,
      buildSearchBody(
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
    return 0;
  },
} satisfies CommandDescriptor<
  typeof districtSectorArgsSchema,
  typeof envSchema
>;

export const postcodeSectorsCommand = {
  description:
    "UK postcode sectors reachable within a travel time (time-filter/postcode-sectors)",
  options: districtSectorOptions,
  help:
    `Lists the UK postcode sectors (e.g. SE1 7) where at least --threshold of
postcodes are reachable within --travel-time of a point (UK only). Without
--depart or --arrive the search uses the current time.

Uses POST /v4/time-filter/postcode-sectors. See
https://docs.traveltime.com/api/reference/postcode-sector-filter.

Example:
  traveltime postcode-sectors --to 51.507,-0.128 --mode public_transport \\
      --travel-time 45m --threshold 0.5

${commonHelpNotes}`,
  argsSchema: districtSectorArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      TimeFilterPostcodeSectorsBody,
      buildSearchBody(
        { ...args, threshold: args.threshold ?? 0.1 },
        "postcode-sectors",
        ["coverage"],
      ),
    );
    await writeJson(
      stdout,
      await callApi(() => timeFilterPostcodeSectors(body, { signal }, fetchFn)),
    );
    return 0;
  },
} satisfies CommandDescriptor<
  typeof districtSectorArgsSchema,
  typeof envSchema
>;
