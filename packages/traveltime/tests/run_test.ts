import { assert, assertEquals, assertRejects } from "@std/assert";
import type { CommandContext } from "@hometool/cli/command";
import { envSchema, type TravelTimeEnv } from "../lib/env.ts";
import { apiFetch } from "../lib/http.ts";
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
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen: () => {} },
    async (request) => {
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
  );
  const env = envSchema.parse({
    TRAVELTIME_APP_ID: "test-app-id",
    TRAVELTIME_API_KEY: "test-api-key",
    TRAVELTIME_API_URL: `http://127.0.0.1:${server.addr.port}${basePath}`,
  });
  return { env, requests, shutdown: () => server.shutdown() };
}

Deno.test("apiFetch preserves a custom API base path", async () => {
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

Deno.test("apiFetch refuses to send credentials to another origin", async () => {
  const server = serve(() => Response.json({}));
  try {
    await assertRejects(
      async () => {
        await apiFetch(server.env, new AbortController().signal)(
          "https://example.com/v4/status",
        );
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
  stdinText = "",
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
    stdin: new Blob([stdinText]).stream() as ReadableStream<
      Uint8Array<ArrayBuffer>
    >,
    stdout: sink(chunks),
    stderr: sink(stderrChunks),
    stdoutText: () =>
      chunks.map((chunk) => new TextDecoder().decode(chunk)).join(""),
  };
}

const timeMapCollection = { type: "FeatureCollection", features: [] };

Deno.test("time-map posts a built search and asks for GeoJSON", async () => {
  const server = serve(() =>
    Response.json(timeMapCollection, {
      headers: { "content-type": "application/geo+json" },
    })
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
      departure_searches: [{
        id: "time-map",
        coords: { lat: 51.507, lng: -0.128 },
        transportation: { type: "walking" },
        travel_time: 1800,
        departure_time: "2026-09-01T08:30:00Z",
      }],
    });
    assertEquals(JSON.parse(context.stdoutText()), timeMapCollection);
  } finally {
    await server.shutdown();
  }
});

Deno.test("time-map supports an arrival search with an extended mode", async () => {
  const server = serve(() =>
    Response.json(timeMapCollection, {
      headers: { "content-type": "application/geo+json" },
    })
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
      arrival_searches: [{
        id: "time-map",
        coords: { lat: 51.507, lng: -0.128 },
        transportation: { type: "bus" },
        travel_time: 2700,
        arrival_time: "2026-09-01T09:00:00Z",
      }],
    });
    assertEquals(JSON.parse(context.stdoutText()), timeMapCollection);
  } finally {
    await server.shutdown();
  }
});

const complexTimeFilterBody = {
  locations: [
    { id: "office", coords: { lat: 51.507, lng: -0.128 } },
    { id: "home", coords: { lat: 51.525, lng: -0.088 } },
    { id: "gym", coords: { lat: 51.503, lng: -0.113 } },
  ],
  departure_searches: [{
    id: "commute",
    departure_location_id: "office",
    arrival_location_ids: ["home", "gym"],
    transportation: { type: "public_transport", walking_time: 600 },
    travel_time: 3600,
    departure_time: "2026-09-01T17:30:00Z",
    properties: ["travel_time", "distance", "fares"],
    range: { enabled: true, max_results: 3, width: 900 },
  }],
};

const timeFilterResult = {
  results: [{
    search_id: "commute",
    locations: [{
      id: "home",
      properties: [{ travel_time: 1450, distance: 4200 }],
    }],
    unreachable: ["gym"],
  }],
};

Deno.test("time-filter --request - forwards a complex body from stdin", async () => {
  const server = serve(() => Response.json(timeFilterResult));
  try {
    const args = timeFilterCommand.argsSchema.parse({
      options: { request: ["-"] },
      positionals: [],
    });
    const context = makeContext(
      args,
      server.env,
      JSON.stringify(complexTimeFilterBody),
    );
    await timeFilterCommand.run(context);
    const request = server.requests[0];
    assertEquals(request.method, "POST");
    assertEquals(request.path, "/v4/time-filter");
    assertEquals(request.headers.get("content-type"), "application/json");
    assertEquals(request.body, complexTimeFilterBody);
    assertEquals(JSON.parse(context.stdoutText()), timeFilterResult);
  } finally {
    await server.shutdown();
  }
});

Deno.test("time-filter --request rejects an invalid body before any network access", async () => {
  const args = timeFilterCommand.argsSchema.parse({
    options: { request: ["-"] },
    positionals: [],
  });
  const env = envSchema.parse({
    TRAVELTIME_APP_ID: "app",
    TRAVELTIME_API_KEY: "key",
    // A port nothing listens on: reaching the network would fail differently.
    TRAVELTIME_API_URL: "http://127.0.0.1:9",
  });
  const context = makeContext(
    args,
    env,
    JSON.stringify({ departure_searches: [{ id: "broken" }] }),
  );
  const error = await assertRejects(
    () => timeFilterCommand.run(context),
    Error,
    "invalid request body",
  );
  assert(error.message.includes("locations"), "names the missing field");
});

Deno.test("supported-locations posts built locations and validates the response", async () => {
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

Deno.test("supported-locations surfaces a response that fails validation", async () => {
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

Deno.test("API failures are reported with status and description", async () => {
  const server = serve(() =>
    Response.json({
      error_code: 2,
      description: "The application id or key is invalid",
      documentation_link:
        "https://docs.traveltime.com/api/overview/error-codes",
    }, { status: 401 })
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
      Error,
      "HTTP 401",
    );
    assert(error.message.includes("The application id or key is invalid"));
    assert(error.message.includes("error code 2"));
  } finally {
    await server.shutdown();
  }
});

Deno.test("a non-JSON error body still reports the HTTP status", async () => {
  const server = serve(() =>
    new Response("<html>Bad Gateway</html>", {
      status: 502,
      headers: { "content-type": "text/html" },
    })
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

Deno.test("requests are cancelled when the command signal aborts", async () => {
  const gate = Promise.withResolvers<void>();
  const server = serve(() => {
    gate.resolve();
    return new Response(
      new ReadableStream<Uint8Array>({ start() {} }),
      { headers: { "content-type": "application/json" } },
    );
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
