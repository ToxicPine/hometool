import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { timeMap } from "../../../clients/traveltime/generated/client.ts";
import { TimeMapBody } from "../../../clients/traveltime/generated/schemas/timeMapBody.zod.ts";
import { ENV_HELP, envSchema } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { withFeatureIds } from "../lib/geojson.ts";
import { readRequestBody } from "../lib/io.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  coordsValue,
  fullModes,
  rejectWithRequest,
  resolveDirection,
  stringOption,
  timeValue,
  travelTimeValue,
} from "../lib/options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      from: stringOption("from").pipe(coordsValue.optional()),
      to: stringOption("to").pipe(coordsValue.optional()),
      "travel-time": stringOption("travel-time").pipe(
        travelTimeValue(14400).optional(),
      ),
      mode: stringOption("mode").pipe(fullModes.optional()),
      depart: stringOption("depart").pipe(timeValue.optional()),
      arrive: stringOption("arrive").pipe(timeValue.optional()),
      request: stringOption("request"),
    }),
    positionals: z.tuple([], {
      error: "time-map takes no positional arguments",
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
          ["--depart", options.depart !== undefined],
          ["--arrive", options.arrive !== undefined],
        ])
      ) {
        return z.NEVER;
      }
      return {
        kind: "request" as const,
        source: options.request,
      };
    }
    const search = resolveDirection(options, ctx);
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
    };
  });

type SearchArgs = Extract<z.output<typeof argsSchema>, { kind: "search" }>;

function buildRequestBody({ search, travelTime, mode }: SearchArgs) {
  const searchBody = {
    id: "time-map",
    coords: search.point,
    transportation: { type: mode },
    travel_time: travelTime,
    [search.direction === "departure" ? "departure_time" : "arrival_time"]:
      search.time,
  };
  return validateRequest(
    TimeMapBody,
    search.direction === "departure"
      ? { departure_searches: [searchBody] }
      : { arrival_searches: [searchBody] },
  );
}

export const timeMapCommand = {
  description:
    "Isochrones: the area reachable within a maximum travel time (time-map)",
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
    request: {
      aliases: ["r"],
      value: "<file>",
      description: 'Full time-map request body as JSON; "-" reads stdin',
    },
  },
  help:
    `Draws the area reachable within --travel-time of a point. With --from the
shape covers everywhere you can reach when leaving that point; with --to it
covers everywhere you can start from and still arrive there in time. Without
--depart or --arrive the search uses the current time.

The command returns a GeoJSON FeatureCollection. It uses POST /v4/time-map and
supports all transport modes. Use --request for multi-search bodies with
unions, intersections, ranges and level_of_detail. See
https://docs.traveltime.com/api/reference/isochrones for the body format.

Examples:
  traveltime time-map --from 51.507,-0.128 --mode walking --travel-time 30m
  traveltime time-map --to 51.507,-0.128 --arrive 2026-09-01T09:00:00Z \\
      --mode public_transport --travel-time 45m
  traveltime time-map --request body.json
  echo '{"departure_searches":[...]}' | traveltime time-map --request -

Note: write --from=<lat,lng> (equals form) when the latitude is negative.

${ENV_HELP}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const options = { signal, headers: { Accept: "application/geo+json" } };
    let body: ReturnType<typeof buildRequestBody>;
    if (args.kind === "request") {
      body = validateRequest(
        TimeMapBody,
        await readRequestBody(args.source, stdin, signal),
      );
    } else {
      body = buildRequestBody(args);
    }
    return await writeJson(
      stdout,
      withFeatureIds(
        await callApi(() => timeMap(body, options, fetchFn)),
      ),
    );
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
