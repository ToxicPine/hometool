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

export class SpareroomError extends CliError {
  constructor(message: string, options: CliErrorOptions = {}) {
    super(message, options);
    this.name = "SpareroomError";
  }
}

export interface SpareroomClient {
  baseUrl: string;
  apiUrl: string;
  userAgent: string;
  cookie: string;
  signal: AbortSignal;
  fetchImpl?: Fetch;
}

function sameSite(origin: string, client: SpareroomClient): boolean {
  return (
    origin === new URL(client.baseUrl).origin ||
    origin === new URL(client.apiUrl).origin
  );
}

export async function request(
  client: SpareroomClient,
  url: URL,
  // SpareRoom's only write shape is a form post; everything else is a GET,
  // including search creation, which answers with a redirect the caller
  // reads rather than follows.
  init?: { method: "POST"; form: Record<string, string> },
): Promise<Response> {
  const fetchImpl = client.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    accept: "application/json",
    "user-agent": client.userAgent,
  };
  // Both configured origins are spareroom.co.uk hosts sharing one session,
  // but a misdirected base URL must not receive a live credential.
  if (sameSite(url.origin, client)) {
    headers.cookie = client.cookie;
  }
  let body: string | undefined;
  if (init !== undefined) {
    headers.origin = client.baseUrl;
    headers.referer = client.baseUrl + "/";
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(init.form).toString();
  }
  try {
    return await fetchImpl(url, {
      method: init?.method ?? "GET",
      body,
      headers,
      redirect: "manual",
      signal: client.signal,
    });
  } catch (error: unknown) {
    if (client.signal.aborted) {
      throw client.signal.reason;
    }
    throw new SpareroomError(
      `request to ${url.host} failed: ${describeError(error)}`,
      { cause: error },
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
  throw new SpareroomError(message, { ...metadata, ...details });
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

// SpareRoom answers a signed-out request with 200 and an error payload
// (response_id 600), never a 401, so a rejected session is recognised by
// the body rather than the status.
const AUTH_RESPONSE_ID = 600;

function raiseBodyError(body: unknown, subject: string): void {
  if (typeof body !== "object" || body === null) {
    return;
  }
  const record = body as Record<string, unknown>;
  const error = record.error ?? record.response;
  // Numbers arrive as numbers or numeric strings depending on the endpoint,
  // so the comparisons coerce rather than trusting one spelling.
  if (Number(record.response_id) === AUTH_RESPONSE_ID) {
    throw new SpareroomError(
      "SpareRoom rejected the session: SPAREROOM_SESSION_KEY/SPAREROOM_SESSION_ID are invalid or have expired (sign in again and copy fresh cookies)",
      { exitCode: EXIT_AUTH },
    );
  }
  if (
    record.success !== undefined &&
    Number(record.success) === 0 &&
    typeof error === "string"
  ) {
    throw new SpareroomError(`SpareRoom rejected the ${subject} request`, {
      details: error,
    });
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
  } catch (error: unknown) {
    throw new SpareroomError(
      `SpareRoom returned a malformed ${subject} response`,
      { cause: error },
    );
  }
  raiseBodyError(body, subject);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new SpareroomError(
      `SpareRoom returned an unexpected ${subject} shape: ${
        parsed.error.issues[0]?.message ?? "unknown issue"
      }`,
    );
  }
  return parsed.data;
}
