import { z } from "zod";

export const DEFAULT_API_URL = "https://api.traveltimeapp.com";

export const envSchema = z.object({
  TRAVELTIME_APP_ID: z
    .string({
      error: "set TRAVELTIME_APP_ID to your TravelTime application ID",
    })
    .min(1, { error: "TRAVELTIME_APP_ID must not be empty" }),
  TRAVELTIME_API_KEY: z
    .string({ error: "set TRAVELTIME_API_KEY to your TravelTime API key" })
    .min(1, { error: "TRAVELTIME_API_KEY must not be empty" }),
  TRAVELTIME_API_URL: z
    .url({
      protocol: /^https?$/,
      error: "TRAVELTIME_API_URL must be a valid HTTP(S) URL",
    })
    .default(DEFAULT_API_URL),
});

export type TravelTimeEnv = z.output<typeof envSchema>;

export const ENV_HELP = `Environment:
  TRAVELTIME_APP_ID   TravelTime application ID (sent as X-Application-Id)
  TRAVELTIME_API_KEY  TravelTime API key (sent as X-Api-Key)
  TRAVELTIME_API_URL  API base URL (default: ${DEFAULT_API_URL})`;

export const EXIT_CODES_HELP = `Exit codes:
  0 success   1 failure   2 invalid usage   130 interrupted`;
