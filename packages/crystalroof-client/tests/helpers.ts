import type { Fetch } from "@hometool/misc/fetch";
import type { CrystalRoofWebClient } from "../lib/http.ts";

export const testEnv = {
  CRYSTALROOF_CLIENT_API_URL: "https://crystalroof.invalid/data-api",
  CRYSTALROOF_CLIENT_SITE_URL: "https://crystalroof.invalid",
  CRYSTALROOF_CLIENT_USER_AGENT: "test-browser/1.0",
  CRYSTALROOF_CLIENT_AWS_WAF_TOKEN: "test-waf-token",
};

export function testClient(
  fetchImpl: Fetch,
  signal = new AbortController().signal,
): CrystalRoofWebClient {
  return {
    apiUrl: testEnv.CRYSTALROOF_CLIENT_API_URL,
    siteUrl: testEnv.CRYSTALROOF_CLIENT_SITE_URL,
    userAgent: testEnv.CRYSTALROOF_CLIENT_USER_AGENT,
    wafToken: testEnv.CRYSTALROOF_CLIENT_AWS_WAF_TOKEN,
    signal,
    fetchImpl,
  };
}

export function jsonData(data: unknown): Response {
  return Response.json({ status: { code: 200 }, data });
}
