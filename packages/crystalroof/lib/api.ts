import { z } from "zod";
import type { CommandContext } from "@hometool/cli/command";
import { CliError, exciseSecret, renderIssues } from "@hometool/cli/error";
import { writeJson } from "@hometool/misc/encoding";
import type { CrystalRoofRequestOptions } from "@crystalroof-client/fetch.ts";

const NO_API_KEY =
  "set CRYSTALROOF_API_KEY to your Crystal Roof API key (the public documentation uses DEMO for its restricted test area)";

export const envSchema = z.object({
  CRYSTALROOF_API_KEY: z.string({ error: NO_API_KEY }).min(1, {
    error: NO_API_KEY,
  }),
  CRYSTALROOF_API_URL: z.url().default(
    "https://crystalroof.co.uk/customer-api",
  ),
});

export type Env = z.output<typeof envSchema>;

export const environmentHelp = `Environment:
  CRYSTALROOF_API_KEY  Crystal Roof API key, sent as the api_key query parameter (required)
  CRYSTALROOF_API_URL  API base URL (default: https://crystalroof.co.uk/customer-api)`;

export const exitCodesHelp = `Exit codes:
  0 success   1 failure   2 invalid usage   130 interrupted`;

export const locationArgumentHelp = `Arguments:
  <location>  UK postcode ("W6 0WW" or w60ww), coordinates as <lat>,<long>
              (51.496105,-0.242921), or a UPRN such as uprn34134534`;

export interface ApiResponse {
  data: unknown;
  status: number;
  headers: Headers;
}

/** Query parameters as the CLI builds them, before an operation narrows them. */
export type QueryParams = Record<
  string,
  string | string[] | number | boolean | undefined
>;

/**
 * A generated operation that takes a location, query parameters and request
 * options — the shape of every filterable Crystal Roof method. The type
 * rejects a params-taking operation wired into a location-only command; the
 * converse miswiring compiles (QueryParams' index signature satisfies the
 * weak RequestInit check), and is caught instead by the coverage tests,
 * which invoke every command.
 */
export type GeneratedOperation<Params extends QueryParams> = (
  location: string,
  params: Params,
  options: CrystalRoofRequestOptions,
) => Promise<ApiResponse>;

export function requestOptions(
  env: Env,
  signal: AbortSignal,
): CrystalRoofRequestOptions {
  return {
    baseUrl: env.CRYSTALROOF_API_URL,
    apiKey: env.CRYSTALROOF_API_KEY,
    signal,
  };
}

/**
 * Perform a request through one of the generated client operations, then
 * write the successful payload to stdout: JSON responses as formatted JSON,
 * binary responses (e.g. Mapbox vector tiles) as raw bytes.
 */
export async function callAndEmit(
  context: Pick<CommandContext<unknown, Env>, "env" | "signal" | "stdout">,
  invoke: (options: CrystalRoofRequestOptions) => Promise<ApiResponse>,
): Promise<number> {
  let response: ApiResponse;
  try {
    response = await invoke(requestOptions(context.env, context.signal));
  } catch (error) {
    // The generated client validates every JSON response against the schema
    // the OpenAPI document promises, so a ZodError here is the API's answer
    // being wrong, not the user's arguments.
    if (error instanceof z.ZodError) {
      throw new CliError(
        `the Crystal Roof API returned a response that does not match its documented schema:\n${
          renderIssues(error)
        }`,
      );
    }
    // Enumerated leak case 1: a transport failure's cause embeds the
    // request URL, which carries api_key as a query parameter. The
    // boundary knows both the case and the value, so the key is excised
    // here, before the text becomes an error's `details`.
    if (error instanceof TypeError && !context.signal.aborted) {
      throw new CliError(
        `could not reach the Crystal Roof API at ${context.env.CRYSTALROOF_API_URL}`,
        {
          details: exciseSecret(
            transportDetail(error),
            context.env.CRYSTALROOF_API_KEY,
          ),
        },
      );
    }
    throw error;
  }
  if (response.status < 200 || response.status >= 300) {
    throw apiError(response, context.env.CRYSTALROOF_API_KEY);
  }
  if (response.data instanceof Uint8Array) {
    await context.stdout.write(response.data);
    return 0;
  }
  await writeJson(context.stdout, response.data);
  return 0;
}

function transportDetail(error: TypeError): string {
  const cause = error.cause === undefined
    ? ""
    : error.cause instanceof Error
    ? error.cause.message
    : String(error.cause);
  return cause === "" ? error.message : `${error.message}: ${cause}`;
}

// Enumerated leak case 2: the API echoes the request URL — api_key
// included — into its error bodies. The message stays our vocabulary;
// the body's explanation travels as `details` with the key excised here,
// so the runner's truncation can never cut a secret into an unmatchable
// prefix (excision happens strictly before bounding).
function apiError(response: ApiResponse, apiKey: string): CliError {
  const hint = response.status === 401 || response.status === 403
    ? " (is CRYSTALROOF_API_KEY valid for this method?)"
    : "";
  const detail = extractDetail(response.data);
  return new CliError(
    `Crystal Roof API request failed with status ${response.status}${hint}`,
    {
      details: detail === undefined ? undefined : exciseSecret(detail, apiKey),
    },
  );
}

function extractDetail(data: unknown): string | undefined {
  if (typeof data === "string") {
    // HTML error pages are noise; keep plain-text bodies only.
    const text = data.trim();
    return text === "" || text.startsWith("<") ? undefined : text;
  }
  if (
    data !== null && typeof data === "object" && !(data instanceof Uint8Array)
  ) {
    const fields = new Map<string, unknown>(Object.entries(data));
    for (const key of ["message", "error", "detail"]) {
      const value = fields.get(key);
      if (typeof value === "string" && value !== "") {
        return value;
      }
    }
    return JSON.stringify(data);
  }
  return undefined;
}
