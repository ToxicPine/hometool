import type { z } from "zod";

// @hometool/cli exits with an error's `exitCode` when it carries one.
export const EXIT_FAILURE = 1;
export const EXIT_AUTH = 3;
export const EXIT_NOT_FOUND = 4;

export class RightmoveError extends Error {
  readonly status?: number;
  readonly exitCode: number;

  constructor(
    message: string,
    details: { status?: number; exitCode?: number } = {},
  ) {
    super(message);
    this.name = "RightmoveError";
    this.status = details.status;
    this.exitCode = details.exitCode ?? EXIT_FAILURE;
  }
}

export interface RightmoveClient {
  baseUrl: string;
  typeaheadUrl: string;
  userAgent: string;
  cookie?: string;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}

export async function request(
  client: RightmoveClient,
  url: URL,
  accept: string,
  init?: { method: string; body?: string },
): Promise<Response> {
  const fetchImpl = client.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    accept,
    "user-agent": client.userAgent,
  };
  if (client.cookie !== undefined) {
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
  } catch (error) {
    if (client.signal.aborted) {
      throw client.signal.reason;
    }
    throw new RightmoveError(
      `request to ${url.host} failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

export function requireAuthenticated(client: RightmoveClient): void {
  if (client.cookie === undefined) {
    throw new RightmoveError("this command requires RIGHTMOVE_SSO2", {
      exitCode: EXIT_AUTH,
    });
  }
}

export async function expectAuthorized(response: Response): Promise<void> {
  if (response.status === 401 || response.status === 403) {
    await failResponse(
      response,
      "Rightmove rejected the session: RIGHTMOVE_SSO2 is invalid or has expired (sign in again and copy a fresh sso2 cookie)",
      { exitCode: EXIT_AUTH },
    );
  }
}

// Bodies must be drained before throwing, or Deno reports a leaked resource.
export async function failResponse(
  response: Response,
  message: string,
  details: { exitCode?: number } = {},
): Promise<never> {
  await response.body?.cancel();
  throw new RightmoveError(message, {
    status: response.status,
    exitCode: details.exitCode,
  });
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

export async function parseJsonResponse<Schema extends z.ZodType>(
  response: Response,
  schema: Schema,
  subject: string,
): Promise<z.output<Schema>> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new RightmoveError(
      `Rightmove returned a malformed ${subject} response`,
      { status: response.status },
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new RightmoveError(
      `Rightmove returned an unexpected ${subject} shape: ${
        parsed.error.issues[0]?.message ?? "unknown issue"
      }`,
      { status: response.status },
    );
  }
  return parsed.data;
}
