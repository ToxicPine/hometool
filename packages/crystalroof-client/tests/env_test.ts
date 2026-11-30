import { test } from "bun:test";
import { assertEquals, assertMatch } from "../../../tests/assert.ts";
import { envSchema } from "../lib/env.ts";
import { testEnv } from "./helpers.ts";

test("browser session values are required and URLs have safe defaults", () => {
  const missing = envSchema.safeParse({});
  assertEquals(missing.success, false);
  if (!missing.success) {
    assertMatch(missing.error.message, /CRYSTALROOF_CLIENT_AWS_WAF_TOKEN/);
    assertMatch(missing.error.message, /CRYSTALROOF_CLIENT_USER_AGENT/);
  }
  const parsed = envSchema.parse({
    CRYSTALROOF_CLIENT_AWS_WAF_TOKEN: testEnv.CRYSTALROOF_CLIENT_AWS_WAF_TOKEN,
    CRYSTALROOF_CLIENT_USER_AGENT: testEnv.CRYSTALROOF_CLIENT_USER_AGENT,
  });
  assertEquals(
    parsed.CRYSTALROOF_CLIENT_API_URL,
    "https://crystalroof.co.uk/data-api",
  );
  assertEquals(parsed.CRYSTALROOF_CLIENT_SITE_URL, "https://crystalroof.co.uk");
});
