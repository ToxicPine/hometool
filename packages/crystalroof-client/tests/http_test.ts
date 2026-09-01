import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { z } from "zod";
import { CrystalRoofClientError, EXIT_AUTH, getData } from "../lib/http.ts";
import { jsonData, testClient, testEnv } from "./helpers.ts";

const testDataSchema = z.looseObject({ ok: z.boolean() });

Deno.test("data requests carry only the scoped browser session headers", async () => {
  let captured: Request | undefined;
  const client = testClient((input, init) => {
    captured = new Request(input, init);
    return Promise.resolve(jsonData({ ok: true }));
  });

  const data = await getData(
    client,
    "overview/postcode/v5/W60WW",
    "overview",
    testDataSchema,
  );

  assertEquals(data, { ok: true });
  assertEquals(
    captured?.url,
    "https://crystalroof.invalid/data-api/overview/postcode/v5/W60WW",
  );
  assertEquals(
    captured?.headers.get("cookie"),
    `aws-waf-token=${testEnv.CRYSTALROOF_CLIENT_AWS_WAF_TOKEN}`,
  );
  assertEquals(
    captured?.headers.get("user-agent"),
    testEnv.CRYSTALROOF_CLIENT_USER_AGENT,
  );
  assertEquals(
    captured?.headers.get("referer"),
    "https://crystalroof.invalid/",
  );
  assertEquals(captured?.headers.get("token"), null);
  assertEquals(captured?.headers.get("authorization"), null);
});

Deno.test("WAF rejection is reported as an expired browser session", async () => {
  const client = testClient(() =>
    Promise.resolve(new Response("blocked", { status: 403 }))
  );
  const error = await assertRejects(
    () =>
      getData(
        client,
        "overview/postcode/v5/W60WW",
        "overview",
        testDataSchema,
      ),
    CrystalRoofClientError,
    "rejected the browser session",
  );
  assertEquals(error.exitCode, EXIT_AUTH);
  assertStringIncludes(error.message, "CRYSTALROOF_CLIENT_AWS_WAF_TOKEN");
  assertEquals(
    error.message.includes(testEnv.CRYSTALROOF_CLIENT_AWS_WAF_TOKEN),
    false,
  );
});

Deno.test("AWS captcha responses are reported as an expired browser session", async () => {
  const client = testClient(() =>
    Promise.resolve(
      new Response("captcha", {
        status: 405,
        headers: { "x-amzn-waf-action": "captcha" },
      }),
    )
  );
  const error = await assertRejects(
    () =>
      getData(
        client,
        "overview/postcode/v5/W60WW",
        "overview",
        testDataSchema,
      ),
    CrystalRoofClientError,
    "rejected the browser session",
  );
  assertEquals(error.exitCode, EXIT_AUTH);
});

Deno.test("AWS challenge responses are rejected even with a 2xx status", async () => {
  const client = testClient(() =>
    Promise.resolve(
      new Response("challenge", {
        status: 202,
        headers: { "x-amzn-waf-action": "challenge" },
      }),
    )
  );
  const error = await assertRejects(
    () =>
      getData(
        client,
        "overview/postcode/v5/W60WW",
        "overview",
        testDataSchema,
      ),
    CrystalRoofClientError,
    "rejected the browser session",
  );
  assertEquals(error.exitCode, EXIT_AUTH);
});

Deno.test("rate limits retain the server's retry schedule", async () => {
  const client = testClient(() =>
    Promise.resolve(
      new Response("slow down", {
        status: 429,
        headers: { "retry-after": "15" },
      }),
    )
  );
  const error = await assertRejects(
    () =>
      getData(client, "overview/postcode/v5/W60WW", "overview", testDataSchema),
    CrystalRoofClientError,
  );
  assertEquals(typeof error.retryAfter, "string");
  assertEquals(error.status, 429);
});

Deno.test("endpoint data is validated, not merely the response envelope", async () => {
  const client = testClient(() => Promise.resolve(jsonData([])));
  await assertRejects(
    () =>
      getData(
        client,
        "overview/postcode/v5/W60WW",
        "overview",
        testDataSchema,
      ),
    CrystalRoofClientError,
    "unexpected overview response shape",
  );
});
