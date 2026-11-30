import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { distanceMap } from "@hometool/traveltime-client/generated/client.ts";
import { DistanceMapBody } from "@hometool/traveltime-client/generated/schemas/distanceMapBody.zod.ts";
import { ENV_HELP, envSchema, EXIT_CODES_HELP } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  coordsValue,
  distanceModes,
  distanceValue,
  requireAll,
  resolveTimedSearch,
  timeValue,
  valueOption,
} from "../lib/options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      from: valueOption("from", coordsValue),
      to: valueOption("to", coordsValue),
      "travel-distance": valueOption("travel-distance", distanceValue),
      mode: valueOption("mode", distanceModes),
      depart: valueOption("depart", timeValue),
      arrive: valueOption("arrive", timeValue),
    }),
    positionals: z.tuple([], {
      error: "distance-map takes no positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    const search = resolveTimedSearch(options, ctx);
    const complete = requireAll(options, ctx, ["travel-distance", "mode"]);
    if (search === undefined || !complete) {
      return z.NEVER;
    }
    return {
      search,
      travelDistance: options["travel-distance"],
      mode: options.mode,
    };
  });

export const distanceMapCommand = {
  description:
    "Isodistances: the area reachable within a maximum travel distance (distance-map)",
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
    "travel-distance": {
      value: "<distance>",
      description:
        "Maximum travel distance (75m to 800km), e.g. 900, 900m or 5km",
    },
    mode: {
      aliases: ["m"],
      value: "<mode>",
      description: `One of ${distanceModes.options.join(", ")}`,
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
  },
  help: `Like time-map, but bounded by distance travelled rather than time spent.
Without --depart or --arrive the search uses the current time.

Uses POST /v4/distance-map. See
https://docs.traveltime.com/api/reference/distance-map.

Examples:
  traveltime distance-map --from 51.507,-0.128 --mode cycling --travel-distance 5km
  traveltime distance-map --to 51.507,-0.128 --mode walking --travel-distance 900m

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      DistanceMapBody,
      args.search.direction === "departure"
        ? {
            departure_searches: [
              {
                id: "distance-map",
                coords: args.search.point,
                transportation: { type: args.mode },
                travel_distance: args.travelDistance,
                departure_time: args.search.time,
              },
            ],
          }
        : {
            arrival_searches: [
              {
                id: "distance-map",
                coords: args.search.point,
                transportation: { type: args.mode },
                travel_distance: args.travelDistance,
                arrival_time: args.search.time,
              },
            ],
          },
    );
    await writeJson(
      stdout,
      await callApi(() => distanceMap(body, { signal }, fetchFn)),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
