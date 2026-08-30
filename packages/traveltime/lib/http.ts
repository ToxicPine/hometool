import { z } from "zod";
import { CliError, renderIssues } from "@hometool/cli/error";
import { ErrorResponse } from "../../../clients/traveltime/generated/schemas/errorResponse.zod.ts";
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
  return (input, init) => {
    const value = input instanceof Request ? input.url : String(input);
    const apiUrl = new URL(env.TRAVELTIME_API_URL);
    const target = URL.canParse(value) ? new URL(value) : new URL(
      `${env.TRAVELTIME_API_URL.replace(/\/+$/, "")}/${
        value.replace(/^\/+/, "")
      }`,
    );
    if (target.origin !== apiUrl.origin) {
      throw new Error(
        "refusing to send TravelTime credentials to another origin",
      );
    }
    const headers = new Headers(init?.headers);
    headers.set("X-Application-Id", env.TRAVELTIME_APP_ID);
    headers.set("X-Api-Key", env.TRAVELTIME_API_KEY);
    return fetch(target, { ...init, headers, signal }).then(async (res) => {
      // The generated client JSON.parses an error body before attaching the
      // status, so an HTML page from a proxy (502, 504) would surface as
      // "not valid JSON" with the status lost. Refuse it here, with the
      // status, while it is still known.
      const contentType = res.headers.get("content-type") ?? "";
      if (!res.ok && res.body !== null && !contentType.includes("json")) {
        await res.body.cancel();
        throw new CliError(
          `TravelTime API request failed (HTTP ${res.status}); the response was not JSON`,
        );
      }
      return res;
    });
  };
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
        `the TravelTime API response did not match its documented schema\n${
          renderIssues(error)
        }`,
      );
    }
    if (error instanceof SyntaxError) {
      throw new Error(
        "the TravelTime API returned a response that is not valid JSON",
      );
    }
    if (error instanceof Error && "status" in error) {
      const status = (error as { status?: unknown }).status;
      const info = ErrorResponse.safeParse((error as { info?: unknown }).info);
      if (info.success) {
        const documentation = info.data.documentation_link === undefined
          ? ""
          : `\n  see ${info.data.documentation_link}`;
        throw new Error(
          `TravelTime API request failed (HTTP ${status}, error code ${info.data.error_code}): ${info.data.description}${documentation}`,
        );
      }
      throw new Error(`TravelTime API request failed (HTTP ${status})`);
    }
    throw error;
  }
}

/**
 * Validates a request body (built from flags or supplied via --request)
 * against the generated Zod schema for the operation before any network
 * access happens. The original value is returned rather than the parsed
 * copy so the request goes out exactly as written, without schema defaults
 * injected into it.
 */
export function validateRequest<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
): z.input<Schema> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`invalid request body\n${renderIssues(parsed.error)}`);
  }
  return value as z.input<Schema>;
}
