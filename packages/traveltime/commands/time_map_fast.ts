import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { timeMapFast } from "@traveltime-client/generated/client.ts";
import {
  TimeMapFastBody,
  timeMapFastBodyArrivalSearchesOneToManyItemTravelTimeMax,
} from "@traveltime-client/generated/schemas/timeMapFastBody.zod.ts";
import { ENV_HELP, envSchema, EXIT_CODES_HELP } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { withFeatureIds } from "../lib/geojson.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  coordsValue,
  fastModes,
  flagOption,
  requireAll,
  resolveUntimedSearch,
  stringOption,
  travelTimeHelp,
  travelTimeValue,
} from "../lib/options.ts";

const MAX_TRAVEL_TIME =
  timeMapFastBodyArrivalSearchesOneToManyItemTravelTimeMax;

const argsSchema = z
  .object({
    options: z.strictObject({
      from: stringOption("from").pipe(coordsValue.optional()),
      to: stringOption("to").pipe(coordsValue.optional()),
      "travel-time": stringOption("travel-time").pipe(
        travelTimeValue(MAX_TRAVEL_TIME).optional(),
      ),
      mode: stringOption("mode").pipe(fastModes.optional()),
      geojson: flagOption("geojson"),
    }),
    positionals: z.tuple([], {
      error: "time-map-fast takes no positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    const search = resolveUntimedSearch(options, ctx);
    const complete = requireAll(options, ctx, ["travel-time", "mode"]);
    if (search === undefined || !complete) {
      return z.NEVER;
    }
    return {
      search,
      travelTime: options["travel-time"],
      mode: options.mode,
      geojson: options.geojson ?? false,
    };
  });

export const timeMapFastCommand = {
  description:
    "Isochrones from pre-computed data for a typical weekday morning (time-map/fast)",
  options: {
    from: {
      aliases: ["f"],
      value: "<lat,lng>",
      description: "Departure point; the map shows where you can get to",
    },
    to: {
      aliases: ["t"],
      value: "<lat,lng>",
      description: "Arrival point; the map shows where you can come from",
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
    geojson: {
      description: "Return a GeoJSON FeatureCollection",
    },
  },
  help:
    `Like time-map, but served from pre-computed data for much faster responses.
Searches always use the "weekday_morning" arrival time period instead of an
explicit clock time, so there are no --depart/--arrive options. --from builds
a one_to_many search (leaving the point during the period); --to builds a
many_to_one search (arriving at the point during the period).

Uses POST /v4/time-map/fast. Combine or intersect isochrones locally with
geojson-ops. See https://docs.traveltime.com/api/reference/isochrones-fast.

Examples:
  traveltime time-map-fast --to 51.507,-0.128 --mode public_transport --travel-time 45m
  traveltime time-map-fast --from 51.507,-0.128 --mode driving+ferry \\
      --travel-time 1h --geojson

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const options = args.geojson
      ? { signal, headers: { Accept: "application/geo+json" } }
      : { signal };
    const body = validateRequest(TimeMapFastBody, {
      arrival_searches: {
        [
          args.search.direction === "departure" ? "one_to_many" : "many_to_one"
        ]: [{
          id: "time-map-fast",
          coords: args.search.point,
          transportation: { type: args.mode },
          travel_time: args.travelTime,
          arrival_time_period: "weekday_morning",
        }],
      },
    });
    const response = await callApi(() => timeMapFast(body, options, fetchFn));
    await writeJson(
      stdout,
      args.geojson ? withFeatureIds(response) : response,
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
