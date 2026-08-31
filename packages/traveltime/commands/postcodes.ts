import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import {
  timeFilterPostcodeDistricts,
  timeFilterPostcodes,
  timeFilterPostcodeSectors,
} from "@traveltime-client/generated/client.ts";
import { RequestTimeFilterPostcodeDistrictsProperty } from "@traveltime-client/generated/schemas/requestTimeFilterPostcodeDistrictsProperty.zod.ts";
import { RequestTimeFilterPostcodesProperty } from "@traveltime-client/generated/schemas/requestTimeFilterPostcodesProperty.zod.ts";
import {
  TimeFilterPostcodeDistrictsBody,
  timeFilterPostcodeDistrictsBodyDepartureSearchesItemTravelTimeMax,
} from "@traveltime-client/generated/schemas/timeFilterPostcodeDistrictsBody.zod.ts";
import { TimeFilterPostcodesBody } from "@traveltime-client/generated/schemas/timeFilterPostcodesBody.zod.ts";
import { TimeFilterPostcodeSectorsBody } from "@traveltime-client/generated/schemas/timeFilterPostcodeSectorsBody.zod.ts";
import { ENV_HELP, envSchema, EXIT_CODES_HELP } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  type Coordinates,
  coordsValue,
  fullModes,
  repeatableOption,
  requireAll,
  resolveTimedSearch,
  stringOption,
  thresholdValue,
  type TimedSearch,
  timeValue,
  travelTimeHelp,
  travelTimeValue,
} from "../lib/options.ts";

// All three endpoints share the postcode search cap; districts and sectors
// additionally take the share of postcodes that must be reachable.
const MAX_TRAVEL_TIME =
  timeFilterPostcodeDistrictsBodyDepartureSearchesItemTravelTimeMax;
const DEFAULT_THRESHOLD = 0.1;

function searchShape(propertySchema: z.ZodType<string, string>) {
  return {
    from: stringOption("from").pipe(coordsValue.optional()),
    to: stringOption("to").pipe(coordsValue.optional()),
    "travel-time": stringOption("travel-time").pipe(
      travelTimeValue(MAX_TRAVEL_TIME).optional(),
    ),
    mode: stringOption("mode").pipe(fullModes.optional()),
    depart: stringOption("depart").pipe(timeValue.optional()),
    arrive: stringOption("arrive").pipe(timeValue.optional()),
    property: repeatableOption("property").pipe(
      z.array(propertySchema),
    ),
  };
}

interface SearchOptions {
  from?: Coordinates;
  to?: Coordinates;
  "travel-time"?: number;
  mode?: z.output<typeof fullModes>;
  depart?: string;
  arrive?: string;
  property: string[];
}

interface PostcodeSearch {
  search: TimedSearch<Coordinates>;
  travelTime: number;
  mode: string;
  properties: string[];
}

/** The search all three endpoints take, or undefined once ctx has the why. */
function resolveSearch(
  options: SearchOptions,
  ctx: z.core.$RefinementCtx,
): PostcodeSearch | undefined {
  const search = resolveTimedSearch(options, ctx);
  const complete = requireAll(options, ctx, ["travel-time", "mode"]);
  if (search === undefined || !complete) {
    return undefined;
  }
  return {
    search,
    travelTime: options["travel-time"],
    mode: options.mode,
    properties: options.property,
  };
}

const noPositionals = z.tuple([], {
  error: "this command takes no positional arguments",
});

const postcodesArgsSchema = z
  .object({
    options: z.strictObject(searchShape(RequestTimeFilterPostcodesProperty)),
    positionals: noPositionals,
  })
  .transform(({ options }, ctx) => resolveSearch(options, ctx) ?? z.NEVER);

const districtSectorArgsSchema = z
  .object({
    options: z.strictObject({
      ...searchShape(RequestTimeFilterPostcodeDistrictsProperty),
      threshold: stringOption("threshold").pipe(thresholdValue.optional()),
    }),
    positionals: noPositionals,
  })
  .transform(({ options }, ctx) => {
    const resolved = resolveSearch(options, ctx);
    return resolved === undefined ? z.NEVER : {
      ...resolved,
      threshold: options.threshold ?? DEFAULT_THRESHOLD,
    };
  });

function buildSearchBody(
  args: PostcodeSearch & { threshold?: number },
  commandName: string,
  defaultProperties: readonly string[],
) {
  const { search } = args;
  const searchBody = {
    id: commandName,
    coords: search.point,
    transportation: { type: args.mode },
    travel_time: args.travelTime,
    properties: args.properties.length > 0
      ? args.properties
      : [...defaultProperties],
    ...(args.threshold === undefined
      ? {}
      : { reachable_postcodes_threshold: args.threshold }),
  };
  return search.direction === "departure"
    ? { departure_searches: [{ ...searchBody, departure_time: search.time }] }
    : { arrival_searches: [{ ...searchBody, arrival_time: search.time }] };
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
    description: travelTimeHelp(MAX_TRAVEL_TIME),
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

${ENV_HELP}

${EXIT_CODES_HELP}`,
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
      `Share (0 to 1) of postcodes that must be reachable to count; default ${DEFAULT_THRESHOLD}`,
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

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema: districtSectorArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      TimeFilterPostcodeDistrictsBody,
      buildSearchBody(args, "postcode-districts", ["coverage"]),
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

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema: districtSectorArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      TimeFilterPostcodeSectorsBody,
      buildSearchBody(args, "postcode-sectors", ["coverage"]),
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
