import { test } from "bun:test";
import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "../../../tests/assert.ts";
import type { CommandContext } from "@hometool/cli/command";
import { CliError, EXIT_USAGE } from "@hometool/cli/error";
import { H3Body } from "@hometool/traveltime-client/generated/schemas/h3Body.zod.ts";
import { envSchema, type TravelTimeEnv } from "../lib/env.ts";
import { apiFetch, validateRequest } from "../lib/http.ts";
import {
  geohashCommand,
  geohashFastCommand,
  h3Command,
  h3FastCommand,
} from "../commands/grid.ts";
import {
  postcodeDistrictsCommand,
  postcodeSectorsCommand,
} from "../commands/postcodes.ts";
import { routesCommand } from "../commands/routes.ts";
import { supportedLocationsCommand } from "../commands/supported_locations.ts";
import { timeFilterCommand } from "../commands/time_filter.ts";
import { timeMapCommand } from "../commands/time_map.ts";

interface RecordedRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: unknown;
}

interface MockServer {
  env: TravelTimeEnv;
  requests: RecordedRequest[];
  shutdown: () => Promise<void>;
}

function serve(
  handler: (request: RecordedRequest) => Response,
  basePath = "",
): MockServer {
  const requests: RecordedRequest[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      const text = await request.text();
      const recorded: RecordedRequest = {
        method: request.method,
        path: url.pathname,
        query: url.searchParams,
        headers: request.headers,
        body: text === "" ? undefined : JSON.parse(text),
      };
      requests.push(recorded);
      return handler(recorded);
    },
  });
  const env = envSchema.parse({
    TRAVELTIME_APP_ID: "test-app-id",
    TRAVELTIME_API_KEY: "test-api-key",
    TRAVELTIME_API_URL: `http://127.0.0.1:${server.port}${basePath}`,
  });
  return {
    env,
    requests,
    shutdown: async () => {
      await server.stop(true);
    },
  };
}

test("apiFetch preserves a custom API base path", async () => {
  const server = serve(() => Response.json({}), "/proxy");
  try {
    const response = await apiFetch(
      server.env,
      new AbortController().signal,
    )("/v4/status");
    await response.body?.cancel();
    assertEquals(server.requests[0].path, "/proxy/v4/status");
  } finally {
    await server.shutdown();
  }
});

test("apiFetch refuses to send credentials to another origin", async () => {
  const server = serve(() => Response.json({}));
  try {
    await assertRejects(
      async () => {
        await apiFetch(
          server.env,
          new AbortController().signal,
        )("https://example.com/v4/status");
      },
      Error,
      "refusing to send TravelTime credentials",
    );
    assertEquals(server.requests, []);
  } finally {
    await server.shutdown();
  }
});

function makeContext<Args>(
  args: Args,
  env: TravelTimeEnv,
): CommandContext<Args, TravelTimeEnv> & { stdoutText: () => string } {
  const chunks: Uint8Array[] = [];
  const sink = (target: Uint8Array[]) =>
    new WritableStream<Uint8Array>({
      write(chunk) {
        target.push(chunk);
      },
    }).getWriter();
  const stderrChunks: Uint8Array[] = [];
  return {
    args,
    env,
    signal: new AbortController().signal,
    stdout: sink(chunks),
    stderr: sink(stderrChunks),
    stdoutText: () =>
      chunks.map((chunk) => new TextDecoder().decode(chunk)).join(""),
  };
}

const timeMapCollection = { type: "FeatureCollection", features: [] };

test("time-map posts a built search and asks for GeoJSON", async () => {
  const server = serve(() =>
    Response.json(timeMapCollection, {
      headers: { "content-type": "application/geo+json" },
    }),
  );
  try {
    const args = timeMapCommand.argsSchema.parse({
      options: {
        from: ["51.507,-0.128"],
        "travel-time": ["30m"],
        mode: ["walking"],
        depart: ["2026-09-01T08:30:00Z"],
      },
      positionals: [],
    });
    const context = makeContext(args, server.env);
    await timeMapCommand.run(context);
    assertEquals(server.requests.length, 1);
    const request = server.requests[0];
    assertEquals(request.method, "POST");
    assertEquals(request.path, "/v4/time-map");
    assertEquals(request.headers.get("accept"), "application/geo+json");
    assertEquals(request.headers.get("x-application-id"), "test-app-id");
    assertEquals(request.headers.get("x-api-key"), "test-api-key");
    assertEquals(request.body, {
      departure_searches: [
        {
          id: "time-map:departure:51.507,-0.128:walking:1800:2026-09-01T08:30:00Z",
          coords: { lat: 51.507, lng: -0.128 },
          transportation: { type: "walking" },
          travel_time: 1800,
          departure_time: "2026-09-01T08:30:00Z",
        },
      ],
    });
    assertEquals(JSON.parse(context.stdoutText()), timeMapCollection);
  } finally {
    await server.shutdown();
  }
});

test("time-map supports an arrival search with an extended mode", async () => {
  const server = serve(() =>
    Response.json(timeMapCollection, {
      headers: { "content-type": "application/geo+json" },
    }),
  );
  try {
    const args = timeMapCommand.argsSchema.parse({
      options: {
        to: ["51.507,-0.128"],
        arrive: ["2026-09-01T09:00:00Z"],
        "travel-time": ["45m"],
        mode: ["bus"],
      },
      positionals: [],
    });
    const context = makeContext(args, server.env);
    await timeMapCommand.run(context);
    const request = server.requests[0];
    assertEquals(request.method, "POST");
    assertEquals(request.path, "/v4/time-map");
    assertEquals(request.headers.get("accept"), "application/geo+json");
    assertEquals(request.headers.get("x-application-id"), "test-app-id");
    assertEquals(request.body, {
      arrival_searches: [
        {
          id: "time-map:arrival:51.507,-0.128:bus:2700:2026-09-01T09:00:00Z",
          coords: { lat: 51.507, lng: -0.128 },
          transportation: { type: "bus" },
          travel_time: 2700,
          arrival_time: "2026-09-01T09:00:00Z",
        },
      ],
    });
    assertEquals(JSON.parse(context.stdoutText()), timeMapCollection);
  } finally {
    await server.shutdown();
  }
});

test("time-filter serializes the GET matrix query and preserves property arrays", async () => {
  const result = {
    results: [
      {
        search_id: "search",
        locations: [
          { id: "51.525_-0.088", properties: [{ travel_time: 1450 }] },
        ],
        unreachable: ["51.503_-0.113"],
      },
    ],
  };
  const server = serve(() => Response.json(result));
  try {
    const args = timeFilterCommand.argsSchema.parse({
      options: {
        from: ["51.507,-0.128"],
        mode: ["public_transport"],
        depart: ["2026-09-01T08:00:00Z"],
        location: ["51.525,-0.088", "51.503,-0.113"],
      },
      positionals: [],
    });
    const context = makeContext(args, server.env);
    await timeFilterCommand.run(context);
    const request = server.requests[0];
    assertEquals(request.method, "GET");
    assertEquals(request.path, "/v4/time-filter");
    const params = request.query;
    assertEquals(params.get("type"), "public_transport");
    assertEquals(params.get("search_lat"), "51.507");
    assertEquals(params.get("search_lng"), "-0.128");
    // The wire format is lat_lng pairs joined by commas — the underscore
    // and comma must not swap roles.
    assertEquals(params.get("locations"), "51.525_-0.088,51.503_-0.113");
    assertEquals(params.get("departure_time"), "2026-09-01T08:00:00Z");
    assertEquals(JSON.parse(context.stdoutText()), result);
  } finally {
    await server.shutdown();
  }
});

test("supported-locations posts built locations and validates the response", async () => {
  const result = {
    locations: [{ id: "51.507,-0.128", map_name: "gb" }],
    unsupported_locations: ["0,0"],
  };
  const server = serve(() => Response.json(result));
  try {
    const args = supportedLocationsCommand.argsSchema.parse({
      options: { location: ["51.507,-0.128", "0,0"] },
      positionals: [],
    });
    const context = makeContext(args, server.env);
    await supportedLocationsCommand.run(context);
    const request = server.requests[0];
    assertEquals(request.path, "/v4/supported-locations");
    assertEquals(request.body, {
      locations: [
        { id: "51.507,-0.128", coords: { lat: 51.507, lng: -0.128 } },
        { id: "0,0", coords: { lat: 0, lng: 0 } },
      ],
    });
    assertEquals(JSON.parse(context.stdoutText()), result);
  } finally {
    await server.shutdown();
  }
});

test("supported-locations surfaces a response that fails validation", async () => {
  const server = serve(() => Response.json({ bogus: true }));
  try {
    const args = supportedLocationsCommand.argsSchema.parse({
      options: { location: ["51.507,-0.128"] },
      positionals: [],
    });
    const context = makeContext(args, server.env);
    await assertRejects(
      () => supportedLocationsCommand.run(context),
      Error,
      "did not match its documented schema",
    );
  } finally {
    await server.shutdown();
  }
});

test("API failures are reported with status and description", async () => {
  const server = serve(() =>
    Response.json(
      {
        error_code: 2,
        description: "The application id or key is invalid",
        documentation_link:
          "https://docs.traveltime.com/api/overview/error-codes",
      },
      { status: 401 },
    ),
  );
  try {
    const args = routesCommand.argsSchema.parse({
      options: {
        from: ["51.507,-0.128"],
        to: ["51.532,-0.124"],
        mode: ["driving"],
        depart: ["2026-09-01T08:00:00Z"],
      },
      positionals: [],
    });
    const context = makeContext(args, server.env);
    const error = await assertRejects(
      () => routesCommand.run(context),
      CliError,
      "HTTP 401",
    );
    assert(error.message.includes("error code 2"));
    assert(
      (error.details ?? "").includes("The application id or key is invalid"),
    );
  } finally {
    await server.shutdown();
  }
});

test("a non-JSON error body still reports the HTTP status", async () => {
  const server = serve(
    () =>
      new Response("<html>Bad Gateway</html>", {
        status: 502,
        headers: { "content-type": "text/html" },
      }),
  );
  try {
    const args = routesCommand.argsSchema.parse({
      options: {
        from: ["51.507,-0.128"],
        to: ["51.532,-0.124"],
        mode: ["driving"],
        depart: ["2026-09-01T08:00:00Z"],
      },
      positionals: [],
    });
    const error = await assertRejects(
      () => routesCommand.run(makeContext(args, server.env)),
      Error,
      "HTTP 502",
    );
    assert(!error.message.includes("not valid JSON"));
  } finally {
    await server.shutdown();
  }
});

test("requests are cancelled when the command signal aborts", async () => {
  const gate = Promise.withResolvers<void>();
  const server = serve(() => {
    gate.resolve();
    return new Response(new ReadableStream<Uint8Array>({ start() {} }), {
      headers: { "content-type": "application/json" },
    });
  });
  try {
    const args = timeMapCommand.argsSchema.parse({
      options: {
        from: ["51.507,-0.128"],
        "travel-time": ["30m"],
        mode: ["walking"],
      },
      positionals: [],
    });
    const controller = new AbortController();
    const context = {
      ...makeContext(args, server.env),
      signal: controller.signal,
    };
    const running = assertRejects(() => timeMapCommand.run(context));
    await gate.promise;
    controller.abort();
    await running;
  } finally {
    await server.shutdown();
  }
});

const h3Cells = {
  results: [{ search_id: "h3", cells: [{ id: "87283472bffffff" }] }],
};

test("h3 posts a live departure search at the given clock time", async () => {
  const server = serve(() => Response.json(h3Cells));
  try {
    const args = h3Command.argsSchema.parse({
      options: {
        from: ["51.507,-0.128"],
        "travel-time": ["30m"],
        mode: ["public_transport"],
        resolution: ["8"],
        depart: ["2026-09-01T08:30:00Z"],
        property: ["mean", "max"],
      },
      positionals: [],
    });
    const context = makeContext(args, server.env);
    await h3Command.run(context);
    const request = server.requests[0];
    assertEquals(request.path, "/v4/h3");
    assertEquals(request.body, {
      resolution: "8",
      properties: ["mean", "max"],
      departure_searches: [
        {
          id: "h3",
          coords: { lat: 51.507, lng: -0.128 },
          transportation: { type: "public_transport" },
          travel_time: 1800,
          departure_time: "2026-09-01T08:30:00Z",
        },
      ],
    });
    assertEquals(JSON.parse(context.stdoutText()), h3Cells);
  } finally {
    await server.shutdown();
  }
});

test("geohash posts a live arrival search from a cell centroid", async () => {
  const server = serve(() =>
    Response.json({ results: [{ search_id: "geohash", cells: [] }] }),
  );
  try {
    const args = geohashCommand.argsSchema.parse({
      options: {
        to: ["gcpvj0"],
        "travel-time": ["45m"],
        mode: ["driving"],
        resolution: ["5"],
        arrive: ["2026-09-01T09:00:00Z"],
      },
      positionals: [],
    });
    await geohashCommand.run(makeContext(args, server.env));
    const request = server.requests[0];
    assertEquals(request.path, "/v4/geohash");
    assertEquals(request.body, {
      resolution: "5",
      // No --property: the API is asked for the mean travel time only.
      properties: ["mean"],
      arrival_searches: [
        {
          id: "geohash",
          coords: { geohash_centroid: "gcpvj0" },
          transportation: { type: "driving" },
          travel_time: 2700,
          arrival_time: "2026-09-01T09:00:00Z",
        },
      ],
    });
  } finally {
    await server.shutdown();
  }
});

test("h3-fast posts a one_to_many search for the arrival period", async () => {
  const server = serve(() => Response.json(h3Cells));
  try {
    const args = h3FastCommand.argsSchema.parse({
      options: {
        from: ["51.507,-0.128"],
        "travel-time": ["45m"],
        mode: ["public_transport"],
        resolution: ["8"],
      },
      positionals: [],
    });
    await h3FastCommand.run(makeContext(args, server.env));
    const request = server.requests[0];
    assertEquals(request.path, "/v4/h3/fast");
    assertEquals(request.body, {
      resolution: "8",
      properties: ["mean"],
      arrival_searches: {
        one_to_many: [
          {
            id: "h3-fast",
            coords: { lat: 51.507, lng: -0.128 },
            transportation: { type: "public_transport" },
            travel_time: 2700,
            arrival_time_period: "weekday_morning",
          },
        ],
      },
    });
  } finally {
    await server.shutdown();
  }
});

test("geohash-fast posts a many_to_one search for the arrival period", async () => {
  const server = serve(() =>
    Response.json({ results: [{ search_id: "geohash-fast", cells: [] }] }),
  );
  try {
    const args = geohashFastCommand.argsSchema.parse({
      options: {
        to: ["51.507,-0.128"],
        "travel-time": ["1h"],
        mode: ["driving+ferry"],
        resolution: ["5"],
      },
      positionals: [],
    });
    await geohashFastCommand.run(makeContext(args, server.env));
    const request = server.requests[0];
    assertEquals(request.path, "/v4/geohash/fast");
    assertEquals(request.body, {
      resolution: "5",
      properties: ["mean"],
      arrival_searches: {
        many_to_one: [
          {
            id: "geohash-fast",
            coords: { lat: 51.507, lng: -0.128 },
            transportation: { type: "driving+ferry" },
            travel_time: 3600,
            arrival_time_period: "weekday_morning",
          },
        ],
      },
    });
  } finally {
    await server.shutdown();
  }
});

test("postcode-districts sends the default reachable threshold", async () => {
  const server = serve(() =>
    Response.json({
      results: [
        {
          search_id: "postcode-districts",
          districts: [{ code: "SE1", properties: { coverage: 0.42 } }],
        },
      ],
    }),
  );
  try {
    const args = postcodeDistrictsCommand.argsSchema.parse({
      options: {
        from: ["51.507,-0.128"],
        "travel-time": ["30m"],
        mode: ["driving"],
        depart: ["2026-09-01T08:00:00Z"],
      },
      positionals: [],
    });
    await postcodeDistrictsCommand.run(makeContext(args, server.env));
    const request = server.requests[0];
    assertEquals(request.path, "/v4/time-filter/postcode-districts");
    assertEquals(request.body, {
      departure_searches: [
        {
          id: "postcode-districts",
          coords: { lat: 51.507, lng: -0.128 },
          transportation: { type: "driving" },
          travel_time: 1800,
          properties: ["coverage"],
          reachable_postcodes_threshold: 0.1,
          departure_time: "2026-09-01T08:00:00Z",
        },
      ],
    });
  } finally {
    await server.shutdown();
  }
});

test("postcode-sectors sends an explicit threshold and properties", async () => {
  const server = serve(() =>
    Response.json({
      results: [{ search_id: "postcode-sectors", sectors: [] }],
    }),
  );
  try {
    const args = postcodeSectorsCommand.argsSchema.parse({
      options: {
        to: ["51.507,-0.128"],
        "travel-time": ["45m"],
        mode: ["public_transport"],
        arrive: ["2026-09-01T09:00:00Z"],
        threshold: ["0.5"],
        property: ["coverage", "travel_time_all"],
      },
      positionals: [],
    });
    await postcodeSectorsCommand.run(makeContext(args, server.env));
    const request = server.requests[0];
    assertEquals(request.path, "/v4/time-filter/postcode-sectors");
    assertEquals(request.body, {
      arrival_searches: [
        {
          id: "postcode-sectors",
          coords: { lat: 51.507, lng: -0.128 },
          transportation: { type: "public_transport" },
          travel_time: 2700,
          properties: ["coverage", "travel_time_all"],
          reachable_postcodes_threshold: 0.5,
          arrival_time: "2026-09-01T09:00:00Z",
        },
      ],
    });
  } finally {
    await server.shutdown();
  }
});

test("a truncated JSON error body still reports the HTTP status", async () => {
  const server = serve(
    () =>
      new Response('{"error_code": 2, "descrip', {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
  );
  try {
    const args = timeMapCommand.argsSchema.parse({
      options: {
        from: ["51.507,-0.128"],
        "travel-time": ["30m"],
        mode: ["walking"],
      },
      positionals: [],
    });
    const error = await assertRejects(
      () => timeMapCommand.run(makeContext(args, server.env)),
      Error,
      "HTTP 500",
    );
    assert(error.message.includes("not JSON"));
  } finally {
    await server.shutdown();
  }
});

test("an unrecognised error body is quoted alongside the status", async () => {
  const server = serve(() =>
    Response.json(
      { message: "rate limited, retry later" },
      {
        status: 429,
        headers: { "retry-after": "45" },
      },
    ),
  );
  try {
    const args = timeMapCommand.argsSchema.parse({
      options: {
        from: ["51.507,-0.128"],
        "travel-time": ["30m"],
        mode: ["walking"],
      },
      positionals: [],
    });
    const error = await assertRejects(
      () => timeMapCommand.run(makeContext(args, server.env)),
      CliError,
      "HTTP 429",
    );
    // The body's words are foreign prose: they ride in `details`, not the
    // authored message.
    assert((error.details ?? "").includes("rate limited, retry later"));
    assertEquals(typeof error.retryAfter, "string");
  } finally {
    await server.shutdown();
  }
});

// What reaches validateRequest was typed by the user, so a body the schema
// refuses is a usage error and must not read as a failed run.
test("a request the schema refuses exits as invalid usage", () => {
  const error = assertThrows(
    () => validateRequest(H3Body, { resolution: "8" }),
    CliError,
  );
  assertEquals(error.exitCode, EXIT_USAGE);
});
