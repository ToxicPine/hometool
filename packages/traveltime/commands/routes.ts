import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import {
  routes,
  routesGet,
} from "../../../clients/traveltime/generated/client.ts";
import { RoutesBody } from "../../../clients/traveltime/generated/schemas/routesBody.zod.ts";
import { RoutesGetParams } from "../../../clients/traveltime/generated/schemas/routesGetParams.zod.ts";
import { ENV_HELP, envSchema } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { readRequestBody } from "../lib/io.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  coordsValue,
  rejectWithRequest,
  simpleModes,
  stringOption,
  timeValue,
} from "../lib/options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      from: stringOption("from").pipe(coordsValue.optional()),
      to: stringOption("to").pipe(coordsValue.optional()),
      mode: stringOption("mode").pipe(simpleModes.optional()),
      depart: stringOption("depart").pipe(timeValue.optional()),
      arrive: stringOption("arrive").pipe(timeValue.optional()),
      request: stringOption("request"),
    }),
    positionals: z.tuple([], {
      error: "routes takes no positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    if (options.request !== undefined) {
      if (
        !rejectWithRequest(ctx, [
          ["--from", options.from !== undefined],
          ["--to", options.to !== undefined],
          ["--mode", options.mode !== undefined],
          ["--depart", options.depart !== undefined],
          ["--arrive", options.arrive !== undefined],
        ])
      ) {
        return z.NEVER;
      }
      return { kind: "request" as const, source: options.request };
    }
    for (
      const [flag, value] of [
        ["--from", options.from],
        ["--to", options.to],
        ["--mode", options.mode],
      ] as const
    ) {
      if (value === undefined) {
        ctx.addIssue({
          code: "custom",
          message: `missing required option ${flag}`,
        });
      }
    }
    if (options.depart !== undefined && options.arrive !== undefined) {
      ctx.addIssue({
        code: "custom",
        message: "options --depart and --arrive are mutually exclusive",
      });
      return z.NEVER;
    }
    if (
      options.from === undefined || options.to === undefined ||
      options.mode === undefined
    ) {
      return z.NEVER;
    }
    return {
      kind: "search" as const,
      origin: options.from,
      destination: options.to,
      mode: options.mode,
      time: options.arrive !== undefined
        ? { arrival_time: options.arrive }
        : { departure_time: options.depart ?? new Date().toISOString() },
    };
  });

export const routesCommand = {
  description: "Turn-by-turn route between two points (routes)",
  options: {
    from: {
      aliases: ["f"],
      value: "<lat,lng>",
      description: "Route origin",
    },
    to: {
      aliases: ["t"],
      value: "<lat,lng>",
      description: "Route destination",
    },
    mode: {
      aliases: ["m"],
      value: "<mode>",
      description: `One of ${simpleModes.options.join(", ")}`,
    },
    depart: {
      aliases: ["d"],
      value: "<time>",
      description: 'Departure time: "now" or ISO 8601',
    },
    arrive: {
      aliases: ["a"],
      value: "<time>",
      description: 'Arrival time: "now" or ISO 8601',
    },
    request: {
      aliases: ["r"],
      value: "<file>",
      description: 'Full routes request body as JSON; "-" reads stdin',
    },
  },
  help:
    `Calculates a route with turn-by-turn parts between --from and --to (both
required). Give --depart to leave at a time, or --arrive to arrive by a time;
without either the route departs now.

Simple searches use GET /v4/routes. Use --request (POST /v4/routes) for
multiple searches, the remaining transport modes, fares, distances and
ranges. See https://docs.traveltime.com/api/reference/routes for the body
format.

Examples:
  traveltime routes --from 51.507,-0.128 --to 51.532,-0.124 --mode public_transport
  traveltime routes --from 51.507,-0.128 --to 51.532,-0.124 --mode driving \\
      --arrive 2026-09-01T09:00:00Z
  traveltime routes --request routes.json

Note: write --from=<lat,lng> (equals form) when the latitude is negative.

${ENV_HELP}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    if (args.kind === "request") {
      const body = validateRequest(
        RoutesBody,
        await readRequestBody(args.source, stdin, signal),
      );
      return await writeJson(
        stdout,
        await callApi(() => routes(body, { signal }, fetchFn)),
      );
    }
    const params = validateRequest(RoutesGetParams, {
      app_id: env.TRAVELTIME_APP_ID,
      api_key: env.TRAVELTIME_API_KEY,
      type: args.mode,
      origin_lat: args.origin.lat,
      origin_lng: args.origin.lng,
      destination_lat: args.destination.lat,
      destination_lng: args.destination.lng,
      ...args.time,
    });
    const data = await callApi(() => routesGet(params, { signal }, fetchFn));
    return await writeJson(stdout, data);
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
