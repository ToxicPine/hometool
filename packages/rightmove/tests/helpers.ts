import type { RightmoveClient } from "../lib/http.ts";

export function mockClient(
  handler: (url: URL, init?: RequestInit) => Response,
  options: { cookie?: string } = {},
): RightmoveClient {
  return {
    baseUrl: "https://rightmove.invalid",
    typeaheadUrl: "https://los.invalid",
    userAgent: "test",
    cookie: options.cookie ?? "sso2=test-token",
    signal: new AbortController().signal,
    fetchImpl:
      ((input: URL | Request | string, init?: RequestInit) =>
        Promise.resolve(handler(new URL(String(input)), init))) as typeof fetch,
  };
}

export function fixture(name: string): string {
  return Deno.readTextFileSync(
    new URL(`../fixtures/${name}`, import.meta.url),
  );
}
