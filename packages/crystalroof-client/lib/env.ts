import type { Fetch } from "@hometool/misc/fetch";
import { z } from "zod";
import type { CrystalRoofWebClient } from "./http.ts";

const NO_WAF_TOKEN =
  "set CRYSTALROOF_CLIENT_AWS_WAF_TOKEN to the value of the crystalroof.co.uk aws-waf-token cookie";
const NO_USER_AGENT =
  "set CRYSTALROOF_CLIENT_USER_AGENT to the User-Agent from the same browser session as the WAF token";

export const envSchema = z.object({
  CRYSTALROOF_CLIENT_API_URL: z
    .url({ protocol: /^https?$/ })
    .default("https://crystalroof.co.uk/data-api"),
  CRYSTALROOF_CLIENT_SITE_URL: z
    .url({ protocol: /^https?$/ })
    .default("https://crystalroof.co.uk"),
  CRYSTALROOF_CLIENT_USER_AGENT: z.string({ error: NO_USER_AGENT }).min(1, {
    error: NO_USER_AGENT,
  }),
  CRYSTALROOF_CLIENT_AWS_WAF_TOKEN: z
    .string({ error: NO_WAF_TOKEN })
    .min(1, { error: NO_WAF_TOKEN })
    .regex(/^[^;\s]+$/, {
      error:
        "CRYSTALROOF_CLIENT_AWS_WAF_TOKEN must be the bare cookie value (no spaces or ';')",
    }),
});

export type Env = z.output<typeof envSchema>;

export function clientFromEnv(
  env: Env,
  signal: AbortSignal,
  fetchImpl?: Fetch,
): CrystalRoofWebClient {
  return {
    apiUrl: env.CRYSTALROOF_CLIENT_API_URL,
    siteUrl: env.CRYSTALROOF_CLIENT_SITE_URL,
    userAgent: env.CRYSTALROOF_CLIENT_USER_AGENT,
    wafToken: env.CRYSTALROOF_CLIENT_AWS_WAF_TOKEN,
    signal,
    fetchImpl,
  };
}

export const envHelp = `Environment:
  CRYSTALROOF_CLIENT_AWS_WAF_TOKEN  Bare value of the crystalroof.co.uk
                                    aws-waf-token cookie (required)
  CRYSTALROOF_CLIENT_USER_AGENT    User-Agent from the same browser session
                                    as that cookie (required)
  CRYSTALROOF_CLIENT_API_URL       Data API base URL
                                    (default: https://crystalroof.co.uk/data-api)
  CRYSTALROOF_CLIENT_SITE_URL      Consumer site origin used as the Referer
                                    (default: https://crystalroof.co.uk)

The WAF token is a browser session credential. Keep it in a gitignored .env,
never commit it, and replace it when Crystal Roof rejects the session.`;

export const exitCodesHelp = `Exit codes:
  0 success   1 failure   2 invalid usage   3 browser session rejected
  4 requested postcode/data not found   130 interrupted`;
