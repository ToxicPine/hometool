import { z } from "zod";
import type { SpareroomClient } from "./http.ts";

const cookieValue = (name: string) =>
  z
    .string({ error: `set ${name} to your spareroom.co.uk cookie value` })
    .min(1, { error: `${name} must not be empty` })
    .regex(/^[^;\s]+$/, {
      error: `${name} must be a bare cookie value (no spaces or ';')`,
    });

export const envSchema = z.object({
  SPAREROOM_BASE_URL: z
    .url({ protocol: /^https?$/ })
    .default("https://www.spareroom.co.uk"),
  SPAREROOM_API_URL: z
    .url({ protocol: /^https?$/ })
    .default("https://iphoneapp.spareroom.co.uk"),
  SPAREROOM_USER_AGENT: z
    .string()
    .min(1)
    .default("hometool-spareroom/0.1 (+https://github.com/ToxicPine/hometool)"),
  SPAREROOM_SESSION_KEY: cookieValue("SPAREROOM_SESSION_KEY"),
  SPAREROOM_SESSION_ID: cookieValue("SPAREROOM_SESSION_ID"),
});

export type Env = z.output<typeof envSchema>;

export function clientFromEnv(env: Env, signal: AbortSignal): SpareroomClient {
  return {
    baseUrl: env.SPAREROOM_BASE_URL,
    apiUrl: env.SPAREROOM_API_URL,
    userAgent: env.SPAREROOM_USER_AGENT,
    cookie: `session_key=${env.SPAREROOM_SESSION_KEY}; session_id=${env.SPAREROOM_SESSION_ID}`,
    signal,
  };
}

export const exitCodesHelp = `Exit codes:
  0 success   1 failure   2 invalid usage   3 session rejected
  4 requested thing not found   130 interrupted`;

export const envHelp = `Environment:
  SPAREROOM_BASE_URL      SpareRoom origin (default: https://www.spareroom.co.uk)
  SPAREROOM_API_URL       SpareRoom JSON API origin (default:
                          https://iphoneapp.spareroom.co.uk)
  SPAREROOM_USER_AGENT    User-Agent header sent with every request
  SPAREROOM_SESSION_KEY   Value of the spareroom.co.uk "session_key" cookie
  SPAREROOM_SESSION_ID    Value of the spareroom.co.uk "session_id" cookie
                          Both are required. Sign in at spareroom.co.uk, then
                          copy the cookie values from your browser's developer
                          tools. They are session credentials: never commit
                          them, and refresh them when commands report that the
                          session was rejected.`;
