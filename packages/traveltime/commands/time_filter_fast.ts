import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { timeFilterFast } from "../../../clients/traveltime/generated/client.ts";
import { RequestTimeFilterFastProperty } from "../../../clients/traveltime/generated/schemas/requestTimeFilterFastProperty.zod.ts";
import { TimeFilterFastBody } from "../../../clients/traveltime/generated/schemas/timeFilterFastBody.zod.ts";
import { ENV_HELP, envSchema } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { readRequestBody, writeJson } from "../lib/io.ts";
import {
  coordsValue,
  fastModes,
  locationValue,
  rejectWithRequest,
  repeatableOption,
  resolvePoint,
  stringOption,
  travelTimeValue,
} from "../lib/options.ts";

const SEARCH_POINT_ID = "search";

const argsSchema = z
  .object({
    options: z.strictObject({
      from: stringOption("--from (-f)").pipe(coordsValue.optional()),
      to: stringOption("--to (-t)").pipe(coordsValue.optional()),
      location: repeatableOption("--location (-l)").pipe(
        z.array(locationValue).max(100000, {
          error: "at most 100000 --location values are allowed",
        }),
      ),
      "travel-time": stringOption("--travel-time").pipe(
        travelTimeValue(10800).optional(),
      ),
      mode: stringOption("--mode (-m)").pipe(fastModes.optional()),
      property: repeatableOption("--property (-p)").pipe(
        z.array(RequestTimeFilterFastProperty),
      ),
      request: stringOption("--request (-r)"),
    }),
    positionals: z.tuple([], {
      error: "time-filter-fast takes no positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    if (options.request !== undefined) {
      if (
        !rejectWithRequest(ctx, [
          ["--from", options.from !== undefined],
          ["--to", options.to !== undefined],
          ["--location", options.location.length > 0],
          ["--travel-time", options["travel-time"] !== undefined],
          ["--mode", options.mode !== undefined],
          ["--property", options.property.length > 0],
        ])
      ) {
        return z.NEVER;
      }
      return { kind: "request" as const, source: options.request };
    }
    const search = resolvePoint(options, ctx);
    if (options.location.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "at least one --location is required",
      });
    }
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
    const ids = new Set<string>([SEARCH_POINT_ID]);
    for (const location of options.location) {
      if (ids.has(location.id)) {
        ctx.addIssue({
          code: "custom",
          message: location.id === SEARCH_POINT_ID
            ? `location id "${SEARCH_POINT_ID}" is reserved for the --from/--to point`
            : `duplicate location id "${location.id}"; use --location <id>=<lat,lng> to disambiguate`,
        });
      }
      ids.add(location.id);
    }
    if (
      search === undefined || options.location.length === 0 ||
      options["travel-time"] === undefined || options.mode === undefined ||
      ids.size !== options.location.length + 1
    ) {
      return z.NEVER;
    }
    return {
      kind: "search" as const,
      search,
      locations: options.location,
      travelTime: options["travel-time"],
      mode: options.mode,
      properties: options.property.length > 0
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
      description: "Maximum travel time (60s to 3h), e.g. 1800, 45m or 2h",
    },
    mode: {
      aliases: ["m"],
      value: "<mode>",
      description: `One of ${fastModes.options.join(", ")}`,
    },
    property: {
      aliases: ["p"],
      value: "<name>",
      description: `Result property (${
        RequestTimeFilterFastProperty.options.join(", ")
      }); repeatable, default travel_time`,
    },
    request: {
      aliases: ["r"],
      value: "<file>",
      description:
        'Full time-filter/fast request body as JSON; "-" reads stdin',
    },
  },
  help: `High-volume travel time matrix served from pre-computed data. Searches
always use the "weekday_morning" arrival time period rather than an explicit
clock time. --from builds a one_to_many search; --to builds a many_to_one
search. In the response, the --from/--to point has location id
"${SEARCH_POINT_ID}" and each --location is identified by its id (its
coordinate text unless you pass an explicit id, e.g. --location home=51.5,-0.1).

Use --request for multi-search bodies (POST /v4/time-filter/fast). See
https://docs.traveltime.com/api/reference/travel-time-distance-matrix-fast
for the body format.

Examples:
  traveltime time-filter-fast --to 51.507,-0.128 --mode public_transport \\
      --travel-time 1h --location home=51.525,-0.088 --location 51.503,-0.113
  traveltime time-filter-fast --from 51.507,-0.128 --mode driving+ferry \\
      --travel-time 2h --location 51.752,-1.257 --property travel_time \\
      --property distance

Note: write --location=<id>=<lat,lng> (equals form) when the latitude is negative.

${ENV_HELP}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    let body: z.input<typeof TimeFilterFastBody>;
    if (args.kind === "request") {
      body = validateRequest(
        TimeFilterFastBody,
        await readRequestBody(args.source, stdin, signal),
      );
    } else {
      const locationIds = args.locations.map((location) => location.id);
      const common = {
        id: "time-filter-fast",
        transportation: { type: args.mode },
        travel_time: args.travelTime,
        arrival_time_period: "weekday_morning" as const,
        properties: args.properties,
      };
      body = validateRequest(TimeFilterFastBody, {
        locations: [
          { id: SEARCH_POINT_ID, coords: args.search.point },
          ...args.locations,
        ],
        arrival_searches: args.search.direction === "departure"
          ? {
            one_to_many: [{
              ...common,
              departure_location_id: SEARCH_POINT_ID,
              arrival_location_ids: locationIds,
            }],
          }
          : {
            many_to_one: [{
              ...common,
              arrival_location_id: SEARCH_POINT_ID,
              departure_location_ids: locationIds,
            }],
          },
      });
    }
    return await writeJson(
      stdout,
      await callApi(() => timeFilterFast(body, { signal }, fetchFn)),
    );
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
