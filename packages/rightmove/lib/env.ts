import { z } from "zod";
import type { RightmoveClient } from "./http.ts";

export const envSchema = z.object({
  RIGHTMOVE_BASE_URL: z
    .url({ protocol: /^https?$/ })
    .default("https://www.rightmove.co.uk"),
  RIGHTMOVE_TYPEAHEAD_URL: z
    .url({ protocol: /^https?$/ })
    .default("https://los.rightmove.co.uk"),
  RIGHTMOVE_USER_AGENT: z
    .string()
    .min(1)
    .default("hometool-rightmove/0.1 (+https://github.com/ToxicPine/hometool)"),
  RIGHTMOVE_SSO2: z
    .string({ error: "set RIGHTMOVE_SSO2 to your rightmove.co.uk sso2 cookie" })
    .min(1, { error: "RIGHTMOVE_SSO2 must not be empty" })
    .regex(/^[^;\s]+$/, {
      error: "RIGHTMOVE_SSO2 must be a bare cookie value (no spaces or ';')",
    }),
});

export type Env = z.output<typeof envSchema>;

export function clientFromEnv(env: Env, signal: AbortSignal): RightmoveClient {
  return {
    baseUrl: env.RIGHTMOVE_BASE_URL,
    typeaheadUrl: env.RIGHTMOVE_TYPEAHEAD_URL,
    userAgent: env.RIGHTMOVE_USER_AGENT,
    cookie: `sso2=${env.RIGHTMOVE_SSO2}`,
    signal,
  };
}

export const exitCodesHelp = `Exit codes:
  0 success   1 failure   2 invalid usage   3 session rejected
  4 requested thing not found   130 interrupted`;

export const envHelp = `Environment:
  RIGHTMOVE_BASE_URL       Rightmove origin (default: https://www.rightmove.co.uk)
  RIGHTMOVE_TYPEAHEAD_URL  Location lookup origin (default: https://los.rightmove.co.uk)
  RIGHTMOVE_USER_AGENT     User-Agent header sent with every request
  RIGHTMOVE_SSO2           Value of the rightmove.co.uk "sso2" session cookie
                           (required). Sign in at rightmove.co.uk, then copy
                           the cookie value from your browser's developer
                           tools. It is a short-lived session credential:
                           never commit it, and refresh it when commands
                           report that the session was rejected.`;
