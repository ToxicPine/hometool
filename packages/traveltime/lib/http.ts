import type { Fetch } from "@hometool/misc/fetch";
import { z } from "zod";
import {
  CliError,
  exciseSecret,
  EXIT_USAGE,
  renderIssues,
  retryMetadata,
} from "@hometool/cli/error";
import { ErrorResponse } from "@hometool/traveltime-client/generated/schemas/errorResponse.zod.ts";
import type { TravelTimeEnv } from "./env.ts";

/**
 * Builds the fetch implementation injected into the generated client: it
 * resolves the client's relative paths against TRAVELTIME_API_URL, attaches
 * the credential headers, and ties every request to the command's abort
 * signal.
 */
export function apiFetch(
  env: TravelTimeEnv,
  signal: AbortSignal,
): typeof globalThis.fetch {
  const apiUrl = new URL(env.TRAVELTIME_API_URL);
  const request: Fetch = async (input, init) => {
    const value = input instanceof Request ? input.url : String(input);
    const target = URL.canParse(value)
      ? new URL(value)
      : new URL(
          `${env.TRAVELTIME_API_URL.replace(/\/+$/, "")}/${value.replace(
            /^\/+/,
            "",
          )}`,
        );
    if (target.origin !== apiUrl.origin) {
      throw new Error(
        "refusing to send TravelTime credentials to another origin",
      );
    }
    const headers = new Headers(init?.headers);
    headers.set("X-Application-Id", env.TRAVELTIME_APP_ID);
    headers.set("X-Api-Key", env.TRAVELTIME_API_KEY);
    const response = await fetch(target, { ...init, headers, signal });
    if (response.ok || response.body === null) {
      return response;
    }
    // The generated client JSON.parses an error body before attaching the
    // status, so an HTML page from a proxy (502, 504) — or a truncated JSON
    // body — would surface as "not valid JSON" with the status lost. Read it
    // here, while the status is still known, and hand the client back an
    // identical response to consume in place of the one drained.
    // Enumerated leak case: GET requests carry app_id and api_key as query
    // parameters, and a server or proxy may echo the request URL into the
    // error body. This is the one place both the body and the credentials
    // are in hand, so the excision happens here — everything downstream
    // (the generated client, callApi's errors) sees only the safe text.
    const body = exciseSecret(
      exciseSecret(await response.text(), env.TRAVELTIME_API_KEY),
      env.TRAVELTIME_APP_ID,
    );
    let info: unknown;
    try {
      info = JSON.parse(body);
    } catch {
      throw new CliError(
        `TravelTime API request failed (HTTP ${response.status}); the response body was not JSON`,
        retryMetadata(response),
      );
    }
    // Stop here rather than letting the generated client discard the response
    // headers when it turns an error response into an Error. Retry-After is
    // part of the CLI contract and must survive that boundary.
    throw travelTimeApiError(response.status, info, response.headers);
  };
  return Object.assign(request, { preconnect: fetch.preconnect });
}

/**
 * Runs a generated client operation and converts its failure modes (HTTP
 * error statuses, malformed JSON, response schema violations) into readable
 * errors for the shared CLI runner.
 */
export async function callApi<Data>(
  operation: () => Promise<{ data: Data }>,
): Promise<Data> {
  try {
    return (await operation()).data;
  } catch (error: unknown) {
    if (error instanceof z.ZodError) {
      throw new Error(
        `the TravelTime API response did not match its documented schema\n${renderIssues(
          error,
        )}`,
        { cause: error },
      );
    }
    if (error instanceof SyntaxError) {
      throw new Error(
        "the TravelTime API returned a response that is not valid JSON",
        { cause: error },
      );
    }
    // The generated client reports an error status by hanging a numeric
    // `status` and the decoded body on a bare Error. Anything else carrying
    // a `status` came from elsewhere and is rethrown as it is.
    if (
      error instanceof Error &&
      "status" in error &&
      typeof error.status === "number"
    ) {
      const { status } = error;
      const info: unknown = "info" in error ? error.info : undefined;
      const headers =
        "headers" in error && error.headers instanceof Headers
          ? error.headers
          : new Headers();
      throw travelTimeApiError(status, info, headers);
    }
    throw error;
  }
}

function travelTimeApiError(
  status: number,
  info: unknown,
  headers: Headers,
): CliError {
  const metadata = retryMetadata({ status, headers });
  // The API's own words about the failure are foreign prose (already
  // credential-free: apiFetch excised the body), so they ride in the
  // error's `details` slot rather than the authored message.
  const described = ErrorResponse.safeParse(info);
  if (described.success) {
    const { error_code, description, documentation_link } = described.data;
    const documentation =
      documentation_link === undefined ? "" : `\n  see ${documentation_link}`;
    return new CliError(
      `TravelTime API request failed (HTTP ${status}, error code ${error_code})`,
      { details: `${description}${documentation}`, ...metadata },
    );
  }
  return new CliError(`TravelTime API request failed (HTTP ${status})`, {
    details: describeBody(info),
    ...metadata,
  });
}

/** A rendering of an error body the documented schema did not match. */
function describeBody(info: unknown): string | undefined {
  const text = typeof info === "string" ? info : (JSON.stringify(info) ?? "");
  return text === "" || text === "{}" ? undefined : text;
}

/**
 * Validates a request built from the command's options against the generated
 * Zod schema for the operation, before any network access happens. The
 * original value is returned rather than the parsed copy so the request goes
 * out exactly as written, without schema defaults injected into it.
 *
 * Every remaining way to fail here is a value the user typed, so it is a
 * usage error rather than a failure of the run.
 */
export function validateRequest<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
): z.input<Schema> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new CliError(
      `these options do not build a valid request\n${renderIssues(
        parsed.error,
      )}`,
      { exitCode: EXIT_USAGE },
    );
  }
  return value as z.input<Schema>;
}
