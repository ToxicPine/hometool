import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { distanceMap } from "../../../clients/traveltime/generated/client.ts";
import { DistanceMapBody } from "../../../clients/traveltime/generated/schemas/distanceMapBody.zod.ts";
import { ENV_HELP, envSchema } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { readRequestBody, writeJson } from "../lib/io.ts";
import {
  coordsValue,
  distanceModes,
  distanceValue,
  rejectWithRequest,
  resolveDirection,
  stringOption,
  timeValue,
} from "../lib/options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      from: stringOption("--from (-f)").pipe(coordsValue.optional()),
      to: stringOption("--to (-t)").pipe(coordsValue.optional()),
      "travel-distance": stringOption("--travel-distance").pipe(
        distanceValue.optional(),
      ),
      mode: stringOption("--mode (-m)").pipe(distanceModes.optional()),
      depart: stringOption("--depart (-d)").pipe(timeValue.optional()),
      arrive: stringOption("--arrive (-a)").pipe(timeValue.optional()),
      request: stringOption("--request (-r)"),
    }),
    positionals: z.tuple([], {
      error: "distance-map takes no positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    if (options.request !== undefined) {
      if (
        !rejectWithRequest(ctx, [
          ["--from", options.from !== undefined],
          ["--to", options.to !== undefined],
          ["--travel-distance", options["travel-distance"] !== undefined],
          ["--mode", options.mode !== undefined],
          ["--depart", options.depart !== undefined],
          ["--arrive", options.arrive !== undefined],
        ])
      ) {
        return z.NEVER;
      }
      return { kind: "request" as const, source: options.request };
    }
    const search = resolveDirection(options, ctx);
    if (options["travel-distance"] === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "missing required option --travel-distance",
      });
    }
    if (options.mode === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "missing required option --mode",
      });
    }
    if (
      search === undefined || options["travel-distance"] === undefined ||
      options.mode === undefined
    ) {
      return z.NEVER;
    }
    return {
      kind: "search" as const,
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
    request: {
      aliases: ["r"],
      value: "<file>",
      description: 'Full distance-map request body as JSON; "-" reads stdin',
    },
  },
  help:
    `Like time-map, but bounded by distance travelled rather than time spent.
Without --depart or --arrive the search uses the current time.

Use --request for multi-search bodies with unions, intersections and
level_of_detail (POST /v4/distance-map). See
https://docs.traveltime.com/api/reference/distance-map for the body format.

Examples:
  traveltime distance-map --from 51.507,-0.128 --mode cycling --travel-distance 5km
  traveltime distance-map --to 51.507,-0.128 --mode walking --travel-distance 900m

Note: write --from=<lat,lng> (equals form) when the latitude is negative.

${ENV_HELP}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = args.kind === "request"
      ? validateRequest(
        DistanceMapBody,
        await readRequestBody(args.source, stdin, signal),
      )
      : validateRequest(
        DistanceMapBody,
        args.search.direction === "departure"
          ? {
            departure_searches: [{
              id: "distance-map",
              coords: args.search.point,
              transportation: { type: args.mode },
              travel_distance: args.travelDistance,
              departure_time: args.search.time,
            }],
          }
          : {
            arrival_searches: [{
              id: "distance-map",
              coords: args.search.point,
              transportation: { type: args.mode },
              travel_distance: args.travelDistance,
              arrival_time: args.search.time,
            }],
          },
      );
    return await writeJson(
      stdout,
      await callApi(() => distanceMap(body, { signal }, fetchFn)),
    );
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
