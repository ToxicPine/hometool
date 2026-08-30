import { z } from "zod";
import type { CommandContext } from "@hometool/cli/command";
import { CliError, renderIssues } from "@hometool/cli/error";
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
 * options — the shape of every filterable Crystal Roof method. Declaring it
 * keeps a location-only operation out of a command that means to send
 * parameters, which would arrive as the operation's RequestInit.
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
    // A transport failure surfaces as a bare "fetch failed" with the useful
    // part (including the URL) hidden on error.cause, which the CLI runner
    // never prints. Fold it in — redacted, since the URL carries api_key.
    if (error instanceof TypeError && !context.signal.aborted) {
      throw new CliError(
        `could not reach the Crystal Roof API at ${context.env.CRYSTALROOF_API_URL}: ${
          redact(transportDetail(error), context.env.CRYSTALROOF_API_KEY)
        }`,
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

function apiError(response: ApiResponse, apiKey: string): CliError {
  const detail = extractDetail(response.data);
  const hint = response.status === 401 || response.status === 403
    ? " (is CRYSTALROOF_API_KEY valid for this method?)"
    : "";
  return new CliError(
    `Crystal Roof API request failed with status ${response.status}${hint}${
      detail === undefined ? "" : `: ${redact(detail, apiKey)}`
    }`,
  );
}

function extractDetail(data: unknown): string | undefined {
  if (typeof data === "string") {
    // HTML error pages are noise; keep plain-text bodies only.
    const text = data.trim();
    return text === "" || text.startsWith("<") ? undefined : truncate(text);
  }
  if (
    data !== null && typeof data === "object" && !(data instanceof Uint8Array)
  ) {
    for (const key of ["message", "error", "detail"]) {
      const value = (data as Record<string, unknown>)[key];
      if (typeof value === "string" && value !== "") {
        return truncate(value);
      }
    }
    return truncate(JSON.stringify(data));
  }
  return undefined;
}

function truncate(text: string): string {
  return text.length > 400 ? `${text.slice(0, 400)}…` : text;
}

function redact(text: string, apiKey: string): string {
  return text.replaceAll(apiKey, "[redacted]");
}
