import type { ZodType } from "zod";

/**
 * Custom fetch used by the generated Crystal Roof client (see orval.config.ts).
 *
 * The generated code produces server-relative URLs such as
 * `/geography/postcode-details/v1/W60WW?limit=5`. This wrapper joins them to
 * the configured base URL and appends the `api_key` query parameter required
 * by the schema's apiKey security scheme. Base URL and API key travel in the
 * per-request options so this module stays free of environment access.
 */

export interface CrystalRoofRequestOptions extends RequestInit {
  /** API origin plus path prefix, e.g. https://crystalroof.co.uk/customer-api */
  baseUrl: string;
  /** Crystal Roof API key, sent as the api_key query parameter. */
  apiKey: string;
  /** Generated response schema supplied by Orval for runtime validation. */
  schema?: ZodType;
}

export async function crystalRoofFetch<T>(
  url: string,
  options: CrystalRoofRequestOptions,
): Promise<T> {
  if (options?.baseUrl === undefined || options.apiKey === undefined) {
    throw new Error(
      "crystalRoofFetch requires baseUrl and apiKey in the request options",
    );
  }
  const { baseUrl, apiKey, schema, ...init } = options;
  const target = new URL(baseUrl.replace(/\/+$/, "") + url);
  target.searchParams.set("api_key", apiKey);
  const response = await fetch(target, init);
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const data = [204, 205, 304].includes(response.status)
    ? null
    : await readBody(response, contentType);
  if (
    response.ok &&
    data !== null &&
    contentType.includes("json") &&
    schema !== undefined
  ) {
    schema.parse(data);
  }
  // The generated call site picks T, so this envelope cannot be built
  // structurally; the schema.parse above is what makes the assertion honest
  // for the success shape, and error shapes are re-validated by callers.
  return {
    data,
    status: response.status,
    headers: response.headers,
  } as T;
}

async function readBody(
  response: Response,
  contentType: string,
): Promise<unknown> {
  if (!contentType.includes("json") && !contentType.startsWith("text/")) {
    return new Uint8Array(await response.arrayBuffer());
  }
  const text = await response.text();
  if (contentType.startsWith("text/")) {
    return text;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
