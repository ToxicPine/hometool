import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { timeMapFast } from "../../../clients/traveltime/generated/client.ts";
import { TimeMapFastBody } from "../../../clients/traveltime/generated/schemas/timeMapFastBody.zod.ts";
import { ENV_HELP, envSchema } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { withFeatureIds } from "../lib/geojson.ts";
import { readRequestBody } from "../lib/io.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  coordsValue,
  fastModes,
  flagOption,
  rejectWithRequest,
  resolvePoint,
  stringOption,
  travelTimeValue,
} from "../lib/options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      from: stringOption("from").pipe(coordsValue.optional()),
      to: stringOption("to").pipe(coordsValue.optional()),
      "travel-time": stringOption("travel-time").pipe(
        travelTimeValue(10800).optional(),
      ),
      mode: stringOption("mode").pipe(fastModes.optional()),
      geojson: flagOption("geojson"),
      request: stringOption("request"),
    }),
    positionals: z.tuple([], {
      error: "time-map-fast takes no positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    if (options.request !== undefined) {
      if (
        !rejectWithRequest(ctx, [
          ["--from", options.from !== undefined],
          ["--to", options.to !== undefined],
          ["--travel-time", options["travel-time"] !== undefined],
          ["--mode", options.mode !== undefined],
        ])
      ) {
        return z.NEVER;
      }
      return {
        kind: "request" as const,
        source: options.request,
        geojson: options.geojson,
      };
    }
    const search = resolvePoint(options, ctx);
    if (options["travel-time"] === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "missing required option --travel-time",
      });
    }
    if (options.mode === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "missing required option --mode",
      });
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
      geojson: options.geojson,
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
      description: "Maximum travel time (60s to 3h), e.g. 1800, 45m or 2h",
    },
    mode: {
      aliases: ["m"],
      value: "<mode>",
      description: `One of ${fastModes.options.join(", ")}`,
    },
    geojson: {
      description: "Return a GeoJSON FeatureCollection",
    },
    request: {
      aliases: ["r"],
      value: "<file>",
      description: 'Full time-map/fast request body as JSON; "-" reads stdin',
    },
  },
  help:
    `Like time-map, but served from pre-computed data for much faster responses.
Searches always use the "weekday_morning" arrival time period instead of an
explicit clock time, so there are no --depart/--arrive options. --from builds
a one_to_many search (leaving the point during the period); --to builds a
many_to_one search (arriving at the point during the period).

Use --request for multi-search bodies (POST /v4/time-map/fast). See
https://docs.traveltime.com/api/reference/isochrones-fast for the body format.

Examples:
  traveltime time-map-fast --to 51.507,-0.128 --mode public_transport --travel-time 45m
  traveltime time-map-fast --from 51.507,-0.128 --mode driving+ferry \\
      --travel-time 1h --geojson

Note: write --from=<lat,lng> (equals form) when the latitude is negative.

${ENV_HELP}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const options = args.geojson
      ? { signal, headers: { Accept: "application/geo+json" } }
      : { signal };
    const body = args.kind === "request"
      ? validateRequest(
        TimeMapFastBody,
        await readRequestBody(args.source, stdin, signal),
      )
      : validateRequest(TimeMapFastBody, {
        arrival_searches: {
          [
            args.search.direction === "departure"
              ? "one_to_many"
              : "many_to_one"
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
    return await writeJson(
      stdout,
      args.geojson ? withFeatureIds(response) : response,
    );
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
