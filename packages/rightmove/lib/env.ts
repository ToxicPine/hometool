import { z } from "zod";
import type { RightmoveClient } from "./http.ts";

export const publicEnvSchema = z.object({
  RIGHTMOVE_BASE_URL: z.url().default("https://www.rightmove.co.uk"),
  RIGHTMOVE_TYPEAHEAD_URL: z.url().default("https://los.rightmove.co.uk"),
  RIGHTMOVE_USER_AGENT: z.string().min(1).default(
    "hometool-rightmove/0.1 (+https://github.com/ToxicPine/hometool)",
  ),
});

export type PublicEnv = z.output<typeof publicEnvSchema>;

const sso2ValueSchema = z
  .string({ error: "set RIGHTMOVE_SSO2 to your rightmove.co.uk sso2 cookie" })
  .min(1, { error: "RIGHTMOVE_SSO2 must not be empty" })
  .regex(/^[^;\s]+$/, {
    error: "RIGHTMOVE_SSO2 must be a bare cookie value (no spaces or ';')",
  });

// Validated when present but never required, so that commands needing it fail
// at runtime with exit code 3 — "missing" and "expired" behave identically.
export const optionalAuthEnvSchema = publicEnvSchema.extend({
  RIGHTMOVE_SSO2: sso2ValueSchema.optional(),
});

export type OptionalAuthEnv = z.output<typeof optionalAuthEnvSchema>;

export function clientFromEnv(
  env: PublicEnv & { RIGHTMOVE_SSO2?: string },
  signal: AbortSignal,
): RightmoveClient {
  return {
    baseUrl: env.RIGHTMOVE_BASE_URL,
    typeaheadUrl: env.RIGHTMOVE_TYPEAHEAD_URL,
    userAgent: env.RIGHTMOVE_USER_AGENT,
    cookie: env.RIGHTMOVE_SSO2 === undefined
      ? undefined
      : `sso2=${env.RIGHTMOVE_SSO2}`,
    signal,
  };
}

export const exitCodesHelp = `Exit codes:
  0 success   1 failure   2 invalid usage   3 credentials missing or expired
  4 requested thing not found   130 interrupted`;

export const publicEnvHelp = `Environment:
  RIGHTMOVE_BASE_URL       Rightmove origin (default: https://www.rightmove.co.uk)
  RIGHTMOVE_TYPEAHEAD_URL  Location lookup origin (default: https://los.rightmove.co.uk)
  RIGHTMOVE_USER_AGENT     User-Agent header sent with every request`;

export const authedEnvHelp = `${publicEnvHelp}
  RIGHTMOVE_SSO2           Value of the rightmove.co.uk "sso2" session cookie.
                           Sign in at rightmove.co.uk, then copy the cookie
                           value from your browser's developer tools. It is a
                           short-lived session credential: never commit it,
                           and refresh it when commands report 401.`;
