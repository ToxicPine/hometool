import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { timeFilterFast } from "@hometool/traveltime-client/generated/client.ts";
import { RequestTimeFilterFastProperty } from "@hometool/traveltime-client/generated/schemas/requestTimeFilterFastProperty.zod.ts";
import {
  TimeFilterFastBody,
  timeFilterFastBodyArrivalSearchesOneToManyItemTravelTimeMax,
} from "@hometool/traveltime-client/generated/schemas/timeFilterFastBody.zod.ts";
import { ENV_HELP, envSchema, EXIT_CODES_HELP } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  coordsValue,
  fastModes,
  locationValue,
  repeatableOption,
  requireAll,
  resolveUntimedSearch,
  travelTimeHelp,
  travelTimeValue,
  valueOption,
} from "../lib/options.ts";

const SEARCH_POINT_ID = "search";

const MAX_TRAVEL_TIME =
  timeFilterFastBodyArrivalSearchesOneToManyItemTravelTimeMax;

const argsSchema = z
  .object({
    options: z.strictObject({
      from: valueOption("from", coordsValue),
      to: valueOption("to", coordsValue),
      location: repeatableOption("location").pipe(
        z.array(locationValue).max(100000, {
          error: "at most 100000 --location values are allowed",
        }),
      ),
      "travel-time": valueOption(
        "travel-time",
        travelTimeValue(MAX_TRAVEL_TIME),
      ),
      mode: valueOption("mode", fastModes),
      property: repeatableOption("property").pipe(
        z.array(RequestTimeFilterFastProperty),
      ),
    }),
    positionals: z.tuple([], {
      error: "time-filter-fast takes no positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    const search = resolveUntimedSearch(options, ctx);
    if (options.location.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "at least one --location is required",
      });
    }
    const complete = requireAll(options, ctx, ["travel-time", "mode"]);
    const ids = new Set<string>([SEARCH_POINT_ID]);
    for (const location of options.location) {
      if (ids.has(location.id)) {
        ctx.addIssue({
          code: "custom",
          message:
            location.id === SEARCH_POINT_ID
              ? `location id "${SEARCH_POINT_ID}" is reserved for the --from/--to point`
              : `duplicate location id "${location.id}"; use --location <id>=<lat,lng> to disambiguate`,
        });
      }
      ids.add(location.id);
    }
    if (
      search === undefined ||
      !complete ||
      options.location.length === 0 ||
      ids.size !== options.location.length + 1
    ) {
      return z.NEVER;
    }
    return {
      search,
      locations: options.location,
      travelTime: options["travel-time"],
      mode: options.mode,
      properties:
        options.property.length > 0
          ? options.property
          : ["travel_time" as const],
    };
  });

export const timeFilterFastCommand = {
  description:
    "Travel time matrix from pre-computed data, up to 100k locations (time-filter/fast)",
  options: {
    from: {
      aliases: ["f"],
      value: "<lat,lng>",
      description: "Origin; travel goes from here to each --location",
    },
    to: {
      aliases: ["t"],
      value: "<lat,lng>",
      description: "Destination; travel goes from each --location to here",
    },
    location: {
      aliases: ["l"],
      value: "[id=]<lat,lng>",
      description:
        "Target location with optional id; repeat for multiple (up to 100000)",
    },
    "travel-time": {
      value: "<duration>",
      description: travelTimeHelp(MAX_TRAVEL_TIME),
    },
    mode: {
      aliases: ["m"],
      value: "<mode>",
      description: `One of ${fastModes.options.join(", ")}`,
    },
    property: {
      aliases: ["p"],
      value: "<name>",
      description: `Result property (${RequestTimeFilterFastProperty.options.join(
        ", ",
      )}); repeatable, default travel_time`,
    },
  },
  help: `High-volume travel time matrix served from pre-computed data. Searches
always use the "weekday_morning" arrival time period rather than an explicit
clock time. --from builds a one_to_many search; --to builds a many_to_one
search. In the response, the --from/--to point has location id
"${SEARCH_POINT_ID}" and each --location is identified by its id (its
coordinate text unless you pass an explicit id, e.g. --location home=51.5,-0.1).

Uses POST /v4/time-filter/fast. See
https://docs.traveltime.com/api/reference/travel-time-distance-matrix-fast.

Examples:
  traveltime time-filter-fast --to 51.507,-0.128 --mode public_transport \\
      --travel-time 1h --location home=51.525,-0.088 --location 51.503,-0.113
  traveltime time-filter-fast --from 51.507,-0.128 --mode driving+ferry \\
      --travel-time 2h --location 51.752,-1.257 --property travel_time \\
      --property distance

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const locationIds = args.locations.map((location) => location.id);
    const common = {
      id: "time-filter-fast",
      transportation: { type: args.mode },
      travel_time: args.travelTime,
      arrival_time_period: "weekday_morning" as const,
      properties: args.properties,
    };
    const body = validateRequest(TimeFilterFastBody, {
      locations: [
        { id: SEARCH_POINT_ID, coords: args.search.point },
        ...args.locations,
      ],
      arrival_searches:
        args.search.direction === "departure"
          ? {
              one_to_many: [
                {
                  ...common,
                  departure_location_id: SEARCH_POINT_ID,
                  arrival_location_ids: locationIds,
                },
              ],
            }
          : {
              many_to_one: [
                {
                  ...common,
                  arrival_location_id: SEARCH_POINT_ID,
                  departure_location_ids: locationIds,
                },
              ],
            },
    });
    await writeJson(
      stdout,
      await callApi(() => timeFilterFast(body, { signal }, fetchFn)),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
