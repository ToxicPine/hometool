import type { Fetch } from "@hometool/misc/fetch";
import type { z } from "zod";
import {
  CliError,
  type CliErrorOptions,
  describeError,
  retryMetadata,
} from "@hometool/cli/error";

export const EXIT_AUTH = 3;
export const EXIT_NOT_FOUND = 4;

export class RightmoveError extends CliError {
  constructor(message: string, options: CliErrorOptions = {}) {
    super(message, options);
    this.name = "RightmoveError";
  }
}

export interface RightmoveClient {
  baseUrl: string;
  typeaheadUrl: string;
  userAgent: string;
  cookie: string;
  signal: AbortSignal;
  fetchImpl?: Fetch;
}

export async function request(
  client: RightmoveClient,
  url: URL,
  accept: string,
  // Every endpoint that takes an init is a write, and Rightmove's writes are
  // all POSTs — spelling the verb out keeps the same-site headers below from
  // riding along on a request that only reads.
  init?: { method: "POST"; body?: string },
): Promise<Response> {
  const fetchImpl = client.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    accept,
    "user-agent": client.userAgent,
  };
  // The session cookie belongs to the main site only: the typeahead origin
  // does not need it, and both origins are configurable, so a misdirected
  // base URL must not receive a live credential.
  if (url.origin === new URL(client.baseUrl).origin) {
    headers.cookie = client.cookie;
  }
  if (init !== undefined) {
    // mutating endpoints reject requests without a same-site origin/referer
    headers.origin = client.baseUrl;
    headers.referer = client.baseUrl + "/";
    if (init.body !== undefined) {
      headers["content-type"] = "application/json";
    }
  }
  try {
    return await fetchImpl(url, {
      method: init?.method ?? "GET",
      body: init?.body,
      headers,
      signal: client.signal,
    });
  } catch (error: unknown) {
    if (client.signal.aborted) {
      throw client.signal.reason;
    }
    throw new RightmoveError(
      `request to ${url.host} failed: ${describeError(error)}`,
      { cause: error },
    );
  }
}

async function expectAuthorized(response: Response): Promise<void> {
  if (response.status === 401 || response.status === 403) {
    await failResponse(
      response,
      "Rightmove rejected the session: RIGHTMOVE_SSO2 is invalid or has expired (sign in again and copy a fresh sso2 cookie)",
      { exitCode: EXIT_AUTH },
    );
  }
}

// Release response bodies before throwing so connections can be reused.
export async function failResponse(
  response: Response,
  message: string,
  details: CliErrorOptions = {},
): Promise<never> {
  const metadata = retryMetadata(response);
  await response.body?.cancel();
  throw new RightmoveError(message, { ...metadata, ...details });
}

export async function expectOk(
  response: Response,
  action: string,
): Promise<void> {
  if (!response.ok) {
    await failResponse(
      response,
      `${action} failed: ${response.status} ${response.statusText}`,
    );
  }
}

/**
 * The check every signed-in endpoint needs: an expired cookie is reported as
 * one rather than as whatever status the endpoint chose for it.
 */
export async function expectSuccess(
  response: Response,
  action: string,
): Promise<void> {
  await expectAuthorized(response);
  await expectOk(response, action);
}

export async function parseJsonResponse<Schema extends z.ZodType>(
  response: Response,
  schema: Schema,
  subject: string,
): Promise<z.output<Schema>> {
  let body: unknown;
  try {
    body = await response.json();
  } catch (error: unknown) {
    throw new RightmoveError(
      `Rightmove returned a malformed ${subject} response`,
      { cause: error },
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new RightmoveError(
      `Rightmove returned an unexpected ${subject} shape: ${
        parsed.error.issues[0]?.message ?? "unknown issue"
      }`,
    );
  }
  return parsed.data;
}
