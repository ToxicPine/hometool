import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { supportedLocations } from "../../../clients/traveltime/generated/client.ts";
import { SupportedLocationsBody } from "../../../clients/traveltime/generated/schemas/supportedLocationsBody.zod.ts";
import { ENV_HELP, envSchema } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { readRequestBody } from "../lib/io.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  locationValue,
  rejectWithRequest,
  repeatableOption,
  stringOption,
} from "../lib/options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      location: repeatableOption("location").pipe(
        z.array(locationValue),
      ),
      request: stringOption("request"),
    }),
    positionals: z.tuple([], {
      error: "supported-locations takes no positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    if (options.request !== undefined) {
      if (
        !rejectWithRequest(ctx, [
          ["--location", options.location.length > 0],
        ])
      ) {
        return z.NEVER;
      }
      return { kind: "request" as const, source: options.request };
    }
    if (options.location.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "at least one --location is required (or pass --request)",
      });
      return z.NEVER;
    }
    const ids = new Set<string>();
    for (const location of options.location) {
      if (ids.has(location.id)) {
        ctx.addIssue({
          code: "custom",
          message:
            `duplicate location id "${location.id}"; use --location <id>=<lat,lng> to disambiguate`,
        });
        return z.NEVER;
      }
      ids.add(location.id);
    }
    return { kind: "locations" as const, locations: options.location };
  });

export const supportedLocationsCommand = {
  description:
    "Check whether locations are covered by the API (supported-locations)",
  options: {
    location: {
      aliases: ["l"],
      value: "[id=]<lat,lng>",
      description: "Location to check, with optional id; repeatable",
    },
    request: {
      aliases: ["r"],
      value: "<file>",
      description:
        'Full supported-locations request body as JSON; "-" reads stdin',
    },
  },
  help: `Reports, for each location, which map covers it and which locations are
unsupported (POST /v4/supported-locations). In the response each location is
identified by its id: the coordinate text, unless you pass an explicit id
such as --location office=51.5,-0.1.

Examples:
  traveltime supported-locations --location 51.507,-0.128 --location 35.68,139.69
  traveltime supported-locations --location office=51.507,-0.128

Note: write --location=<lat,lng> (equals form) when the latitude is negative.

${ENV_HELP}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdin, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const body = validateRequest(
      SupportedLocationsBody,
      args.kind === "request"
        ? await readRequestBody(args.source, stdin, signal)
        : { locations: args.locations },
    );
    return await writeJson(
      stdout,
      await callApi(() => supportedLocations(body, { signal }, fetchFn)),
    );
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
