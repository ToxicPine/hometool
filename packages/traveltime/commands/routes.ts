import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { routesGet } from "../../../clients/traveltime/generated/client.ts";
import { RoutesGetParams } from "../../../clients/traveltime/generated/schemas/routesGetParams.zod.ts";
import { ENV_HELP, envSchema } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  coordsValue,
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
    }),
    positionals: z.tuple([], {
      error: "routes takes no positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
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
  },
  help:
    `Calculates a route with turn-by-turn parts between --from and --to (both
required). Give --depart to leave at a time, or --arrive to arrive by a time;
without either the route departs now.

Uses GET /v4/routes. See https://docs.traveltime.com/api/reference/routes.

Examples:
  traveltime routes --from 51.507,-0.128 --to 51.532,-0.124 --mode public_transport
  traveltime routes --from 51.507,-0.128 --to 51.532,-0.124 --mode driving \\
      --arrive 2026-09-01T09:00:00Z

Note: write --from=<lat,lng> (equals form) when the latitude is negative.

${ENV_HELP}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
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
    await writeJson(stdout, data);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
