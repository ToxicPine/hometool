import { z } from "zod";

const NO_API_KEY =
  "set CRYSTALROOF_API_KEY to your Crystal Roof API key (the public documentation uses DEMO for its restricted test area)";

export const envSchema = z.object({
  CRYSTALROOF_API_KEY: z.string({ error: NO_API_KEY }).min(1, {
    error: NO_API_KEY,
  }),
  CRYSTALROOF_API_URL: z
    .url({ protocol: /^https?$/ })
    .default("https://crystalroof.co.uk/customer-api"),
});

export type Env = z.output<typeof envSchema>;

export const environmentHelp = `Environment:
  CRYSTALROOF_API_KEY  Crystal Roof API key, sent as the api_key query parameter (required)
  CRYSTALROOF_API_URL  API base URL (default: https://crystalroof.co.uk/customer-api)`;

export const exitCodesHelp = `Exit codes:
  0 success   1 failure   2 invalid usage   130 interrupted`;
