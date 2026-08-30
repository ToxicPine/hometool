import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { mapInfo } from "@traveltime-client/generated/client.ts";
import { ENV_HELP, envSchema, EXIT_CODES_HELP } from "../lib/env.ts";
import { apiFetch, callApi } from "../lib/http.ts";
import { writeJson } from "@hometool/misc/encoding";

const argsSchema = z.object({
  options: z.strictObject({}),
  positionals: z.tuple([], {
    error: "map-info takes no arguments",
  }),
});

export const mapInfoCommand = {
  description: "List supported countries and their features (map-info)",
  options: {},
  help:
    `Lists every map (country or region) the TravelTime API covers, along with
the transport modes and features each supports (GET /v4/map-info). Useful for
checking whether an area supports public_transport searches, fares or
postcode filtering before querying it.

Example:
  traveltime map-info

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema,
  envSchema,
  async run({ env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    await writeJson(
      stdout,
      await callApi(() => mapInfo({ signal }, fetchFn)),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
