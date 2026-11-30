import type { Fetch } from "@hometool/misc/fetch";
import { test } from "bun:test";
import {
  assert,
  assertEquals,
  assertMatch,
  assertNotMatch,
  assertRejects,
  assertStringIncludes,
} from "../../../tests/assert.ts";
import { CliError, EXIT_FAILURE } from "@hometool/cli/error";
import { crystalRoofFetch } from "@hometool/crystalroof-api-client/fetch.ts";
import { commands } from "../registry.ts";
import { raw, runCommand, testEnv } from "./helpers.ts";

test("requests join the base URL and carry the api_key parameter", async () => {
  const { requests } = await runCommand(
    commands["census"],
    raw(["tenure", "W60WW"], { "area-type": ["lsoa"] }),
  );
  assertEquals(requests.length, 1);
  const url = requests[0].url;
  assertEquals(url.origin, "https://api.example.test");
  assertEquals(url.pathname, "/customer-api/housing/tenure/postcode/v1/W60WW");
  assertEquals(url.searchParams.get("api_key"), testEnv.CRYSTALROOF_API_KEY);
  assertEquals(url.searchParams.get("area_type"), "lsoa");
});

test("a trailing slash on the base URL does not double up", async () => {
  const { requests } = await runCommand(
    commands["deprivation"],
    raw(["W60WW"]),
    {
      env: {
        ...testEnv,
        CRYSTALROOF_API_URL: "https://api.example.test/customer-api/",
      },
    },
  );
  assertEquals(
    requests[0].url.pathname,
    "/customer-api/deprivation/indices/postcode/v1/W60WW",
  );
});

test("repeatable filters explode into repeated query parameters", async () => {
  const { requests } = await runCommand(
    commands["schools"],
    raw(["W60WW"], { phase: ["primary,secondary"], limit: ["10"] }),
  );
  const url = requests[0].url;
  assertEquals(url.searchParams.getAll("educationPhase"), [
    "primary",
    "secondary",
  ]);
  assertEquals(url.searchParams.get("limit"), "10");
});

test("boolean and numeric parameters serialize as expected", async () => {
  const { requests } = await runCommand(
    commands["crime-nearby"],
    raw(["W60WW"], {
      radius: ["250"],
      month: ["2023-01"],
      "counts-only": [true],
    }),
  );
  const url = requests[0].url;
  assertEquals(url.searchParams.get("radius"), "250");
  assertEquals(url.searchParams.get("month"), "2023-01");
  assertEquals(url.searchParams.get("counts_only"), "true");
});

test("unset options send no query parameters beyond the api key", async () => {
  const { requests } = await runCommand(commands["crime-rate"], raw(["W60WW"]));
  assertEquals([...requests[0].url.searchParams.keys()], ["api_key"]);
});

test("a bare request pins none of the vendored defaults", async () => {
  // The generated schemas carry the API's defaults as of codegen time; sending
  // them would freeze what the server is free to change, and would send an
  // "off" switch as an explicit no.
  const bare: [keyof typeof commands, string[]][] = [
    ["planning", ["W60WW"]],
    ["planning-tile", ["17", "65444", "43587"]],
    ["crime-nearby", ["W60WW"]],
  ];
  for (const [name, positionals] of bare) {
    const { requests } = await runCommand(commands[name], raw(positionals));
    assertEquals(
      [...requests[0].url.searchParams.keys()],
      ["api_key"],
      `${name} sent more than the api key`,
    );
  }
});

test("an off switch drops out rather than being sent as false", async () => {
  const { requests } = await runCommand(
    commands["planning"],
    raw(["W60WW"], { documents: ["false"] }),
  );
  assertEquals([...requests[0].url.searchParams.keys()], ["api_key"]);
});

test("the abort signal is passed through to fetch", async () => {
  const controller = new AbortController();
  controller.abort();
  await assertRejects(
    () =>
      runCommand(commands["deprivation"], raw(["W60WW"]), {
        signal: controller.signal,
      }),
    DOMException,
  );
});

test("successful responses print formatted JSON on stdout", async () => {
  const { stdoutText } = await runCommand(
    commands["broadband"],
    raw(["W60WW"]),
    {
      response: () =>
        new Response(
          '{"data":{"maximumDownloadSpeed":900},"dataDate":"2025-01-01","refreshedDate":"2025-01-02"}',
          {
            headers: { "content-type": "application/json" },
          },
        ),
    },
  );
  assert(stdoutText.endsWith("\n"));
  assertStringIncludes(stdoutText, '\n  "data"');
  assertEquals(JSON.parse(stdoutText), {
    data: { maximumDownloadSpeed: 900 },
    dataDate: "2025-01-01",
    refreshedDate: "2025-01-02",
  });
});

test("postcode details accepts the API's numeric coordinates", async () => {
  const payload = {
    data: {
      postcode: "W6 0WW",
      latitude: 51.496106,
      longitude: -0.242898,
    },
    dataDate: "2026-05",
    refreshedDate: "2026-07-06",
  };
  const { stdoutText } = await runCommand(
    commands["postcode-details"],
    raw(["W6 0WW"]),
    { response: () => Response.json(payload) },
  );
  assertEquals(JSON.parse(stdoutText), payload);
});

test("crime rate responses accept fractional aggregate rates", async () => {
  const cases = [
    {
      command: commands["crime-rate"],
      responseData: { rank: { Drugs: 104 }, rate: { Drugs: 3.25 } },
    },
    {
      command: commands["crime-history"],
      responseData: { "2011": { Drugs: 3.25 } },
    },
  ] as const;
  for (const { command, responseData } of cases) {
    const payload = {
      data: responseData,
      dataDate: "2026-05",
      refreshedDate: "2026-07-06",
    };
    const { stdoutText } = await runCommand(command, raw(["W6 0WW"]), {
      response: () => Response.json(payload),
    });
    assertEquals(JSON.parse(stdoutText), payload);
  }
});

test("nearby responses accept the API's nullable measurements", async () => {
  const cases = [
    {
      command: commands["bus-stops"],
      responseData: [{ localityCentre: false, distance: 89.1 }],
    },
    {
      command: commands["noise-sources"],
      responseData: {
        aircraft: {
          distanceToClosestPoint: 1031.3,
          noiseClass: null,
          noiseLevel: null,
        },
        rail: {
          distanceToClosestPoint: 728.8,
          noiseClass: null,
          noiseLevel: null,
        },
        road: {
          distanceToClosestPoint: 0,
          noiseClass: "60.0-64.9",
          noiseLevel: 60,
        },
      },
    },
  ] as const;
  for (const { command, responseData } of cases) {
    const payload = {
      data: responseData,
      dataDate: "2026-05",
      refreshedDate: "2026-07-06",
    };
    const { stdoutText } = await runCommand(command, raw(["W6 0WW"]), {
      response: () => Response.json(payload),
    });
    assertEquals(JSON.parse(stdoutText), payload);
  }
});

test("planning responses accept applications without a UPRN", async () => {
  const payload = {
    data: [
      {
        id: "a".repeat(32),
        uprn: null,
        status: "Pending",
        decided: null,
        decision: null,
      },
    ],
  };
  const { stdoutText } = await runCommand(
    commands["planning"],
    raw(["W6 0WW"]),
    { response: () => Response.json(payload) },
  );
  assertEquals(JSON.parse(stdoutText), payload);
});

test("a response that breaks its schema is reported as the API's fault", async () => {
  const error = await assertRejects(
    () =>
      runCommand(commands["broadband"], raw(["W60WW"]), {
        response: () => Response.json({ data: { maximumDownloadSpeed: 900 } }),
      }),
    CliError,
    "does not match its documented schema",
  );
  assertEquals(error.exitCode, EXIT_FAILURE);
});

test("binary responses are written to stdout verbatim", async () => {
  const bytes = new Uint8Array([0x1a, 0x00, 0xff, 0x42]);
  const { stdout } = await runCommand(
    commands["planning-tile"],
    raw(["17", "65444", "43587"], { format: ["mvt"] }),
    {
      response: () =>
        new Response(bytes, {
          headers: { "content-type": "application/vnd.mapbox-vector-tile" },
        }),
    },
  );
  assertEquals(stdout, bytes);
});

test("API failures throw with status and detail, never the key", async () => {
  const error = await assertRejects(
    () =>
      runCommand(commands["deprivation"], raw(["W60WW"]), {
        response: () =>
          new Response(
            JSON.stringify({
              message: `invalid api_key ${testEnv.CRYSTALROOF_API_KEY}`,
            }),
            { status: 403, headers: { "content-type": "application/json" } },
          ),
      }),
    CliError,
  );
  // The authored message carries the status and the hint; the API's own
  // words ride in `details` with the key excised at the boundary.
  assertStringIncludes(error.message, "status 403");
  assertStringIncludes(error.message, "CRYSTALROOF_API_KEY");
  assertStringIncludes(error.details ?? "", "[redacted]");
  assertNotMatch(error.details ?? "", new RegExp(testEnv.CRYSTALROOF_API_KEY));
});

test("API rate limits expose Retry-After metadata", async () => {
  const error = await assertRejects(
    () =>
      runCommand(commands["deprivation"], raw(["W60WW"]), {
        response: () =>
          Response.json(
            { message: "slow down" },
            {
              status: 429,
              headers: { "retry-after": "60" },
            },
          ),
      }),
    CliError,
  );
  assertEquals(typeof error.retryAfter, "string");
});

// The regression that motivated boundary-side excision: when the key sat
// astride the old 400-character truncation cut, the cut ran first and left
// an unredactable prefix. Excision now happens at the boundary, strictly
// before the runner bounds the text, so the position cannot matter.
test("a key astride the truncation boundary still never leaks", async () => {
  const padding = "x".repeat(395);
  const error = await assertRejects(
    () =>
      runCommand(commands["deprivation"], raw(["W60WW"]), {
        response: () =>
          new Response(
            JSON.stringify({
              message: `${padding} api_key=${testEnv.CRYSTALROOF_API_KEY} rejected`,
            }),
            { status: 403, headers: { "content-type": "application/json" } },
          ),
      }),
    CliError,
  );
  const details = error.details ?? "";
  assertStringIncludes(details, "[redacted]");
  for (let length = 4; length <= testEnv.CRYSTALROOF_API_KEY.length; length++) {
    assertNotMatch(
      details,
      new RegExp(testEnv.CRYSTALROOF_API_KEY.slice(0, length)),
    );
  }
});

test("transport failures name the API URL and redact the key", async () => {
  const error = await assertRejects(
    () =>
      runCommand(commands["deprivation"], raw(["W60WW"]), {
        response: () => {
          // fetch buries the useful detail (including the full URL with
          // api_key) on error.cause of a bare "fetch failed" TypeError.
          throw new TypeError("fetch failed", {
            cause: new Error(
              `error sending request for url (https://api.example.test/customer-api/deprivation/indices/postcode/v1/W60WW?api_key=${testEnv.CRYSTALROOF_API_KEY})`,
            ),
          });
        },
      }),
    CliError,
    "could not reach the Crystal Roof API",
  );
  assertStringIncludes(error.message, testEnv.CRYSTALROOF_API_URL);
  assertStringIncludes(error.details ?? "", "[redacted]");
  assertNotMatch(error.details ?? "", new RegExp(testEnv.CRYSTALROOF_API_KEY));
});

test("HTML error bodies are not echoed into the message", async () => {
  const error = await assertRejects(
    () =>
      runCommand(commands["deprivation"], raw(["W60WW"]), {
        response: () =>
          new Response("<html><body>Server Error</body></html>", {
            status: 500,
            headers: { "content-type": "text/html" },
          }),
      }),
    Error,
  );
  assertMatch(error.message, /status 500$/);
});

test("crystalRoofFetch refuses to run unconfigured", async () => {
  await assertRejects(
    // @ts-expect-error Authentication options are deliberately required.
    () => crystalRoofFetch("/geography/postcode-details/v1/W60WW"),
    Error,
    "requires baseUrl and apiKey",
  );
});

test("crystalRoofFetch tolerates non-JSON bodies", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(
    (() =>
      Promise.resolve(
        new Response("plain text", {
          headers: { "content-type": "application/json" },
        }),
      )) as Fetch,
    { preconnect: originalFetch.preconnect },
  );
  try {
    const response = await crystalRoofFetch<{ data: unknown; status: number }>(
      "/x",
      { baseUrl: "https://api.example.test", apiKey: "k" },
    );
    assertEquals(response.data, "plain text");
    assertEquals(response.status, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
