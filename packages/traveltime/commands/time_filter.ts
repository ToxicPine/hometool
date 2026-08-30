import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { timeFilterGet } from "../../../clients/traveltime/generated/client.ts";
import { TimeFilterGetParams } from "../../../clients/traveltime/generated/schemas/timeFilterGetParams.zod.ts";
import { ENV_HELP, envSchema } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  coordsValue,
  repeatableOption,
  resolveDirection,
  simpleModes,
  stringOption,
  timeValue,
} from "../lib/options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      from: stringOption("from").pipe(coordsValue.optional()),
      to: stringOption("to").pipe(coordsValue.optional()),
      location: repeatableOption("location").pipe(
        z.array(coordsValue).max(2000, {
          error: "at most 2000 --location values are allowed",
        }),
      ),
      mode: stringOption("mode").pipe(simpleModes.optional()),
      depart: stringOption("depart").pipe(timeValue.optional()),
      arrive: stringOption("arrive").pipe(timeValue.optional()),
    }),
    positionals: z.tuple([], {
      error: "time-filter takes no positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    const search = resolveDirection(options, ctx);
    if (options.location.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "at least one --location is required",
      });
    }
    if (options.mode === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "missing required option --mode",
      });
    }
    if (
      search === undefined || options.location.length === 0 ||
      options.mode === undefined
    ) {
      return z.NEVER;
    }
    return {
      search,
      locations: options.location,
      mode: options.mode,
    };
  });

export const timeFilterCommand = {
  description:
    "Travel time matrix between a search point and target locations (time-filter)",
  options: {
    from: {
      aliases: ["f"],
      value: "<lat,lng>",
      description:
        "Search origin; travel times are measured to each --location",
    },
    to: {
      aliases: ["t"],
      value: "<lat,lng>",
      description:
        "Search destination; travel times are measured from each --location",
    },
    location: {
      aliases: ["l"],
      value: "<lat,lng>",
      description: "Target location; repeat for multiple (up to 2000)",
    },
    mode: {
      aliases: ["m"],
      value: "<mode>",
      description: `One of ${simpleModes.options.join(", ")}`,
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
  help:
    `Calculates travel times between one search point and up to 2000 locations.
With --from travel goes from the search point to each --location; with --to
travel goes from each --location to the search point. Without --depart or
--arrive the search uses the current time.

Uses GET /v4/time-filter and returns travel times only. See
https://docs.traveltime.com/api/reference/travel-time-distance-matrix.

Examples:
  traveltime time-filter --from 51.507,-0.128 --mode driving \\
      --location 51.525,-0.088 --location 51.503,-0.113
  traveltime time-filter --to 51.507,-0.128 --arrive 2026-09-01T09:00:00Z \\
      --mode public_transport --location 51.525,-0.088

Note: write --location=<lat,lng> (equals form) when the latitude is negative.

${ENV_HELP}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const params = validateRequest(TimeFilterGetParams, {
      app_id: env.TRAVELTIME_APP_ID,
      api_key: env.TRAVELTIME_API_KEY,
      type: args.mode,
      search_lat: args.search.point.lat,
      search_lng: args.search.point.lng,
      locations: args.locations
        .map(({ lat, lng }) => `${lat}_${lng}`)
        .join(","),
      ...(args.search.direction === "departure"
        ? { departure_time: args.search.time }
        : { arrival_time: args.search.time }),
    });
    const data = await callApi(() =>
      timeFilterGet(params, { signal }, fetchFn)
    );
    await writeJson(stdout, data);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
