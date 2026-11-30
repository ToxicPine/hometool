import { test } from "bun:test";
import { assertEquals } from "../../../tests/assert.ts";
import { clientFromEnv, envSchema } from "../lib/env.ts";

function reason(env: Record<string, string>): string {
  const parsed = envSchema.safeParse(env);
  if (parsed.success) {
    throw new Error("expected the environment to be rejected");
  }
  return parsed.error.issues[0]?.message ?? "";
}

test("the session cookie is required by every command", () => {
  assertEquals(
    reason({}),
    "set RIGHTMOVE_SSO2 to your rightmove.co.uk sso2 cookie",
  );
  assertEquals(
    reason({ RIGHTMOVE_SSO2: "" }),
    "RIGHTMOVE_SSO2 must not be empty",
  );
  assertEquals(
    reason({ RIGHTMOVE_SSO2: "value; other=x" }),
    "RIGHTMOVE_SSO2 must be a bare cookie value (no spaces or ';')",
  );
});

test("the origins default, and the cookie reaches the client", () => {
  const env = envSchema.parse({ RIGHTMOVE_SSO2: "token" });
  assertEquals(env.RIGHTMOVE_BASE_URL, "https://www.rightmove.co.uk");
  assertEquals(env.RIGHTMOVE_TYPEAHEAD_URL, "https://los.rightmove.co.uk");
  const client = clientFromEnv(env, new AbortController().signal);
  assertEquals(client.cookie, "sso2=token");
});
