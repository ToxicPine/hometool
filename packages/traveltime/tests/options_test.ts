import { assert, assertEquals, assertFalse } from "./asserts.ts";
import { envSchema } from "../lib/env.ts";
import { distanceMapCommand } from "../commands/distance_map.ts";
import { geocodeCommand } from "../commands/geocoding.ts";
import { h3Command } from "../commands/grid.ts";
import { postcodeDistrictsCommand } from "../commands/postcodes.ts";
import { routesCommand } from "../commands/routes.ts";
import { timeFilterFastCommand } from "../commands/time_filter_fast.ts";
import { timeMapCommand } from "../commands/time_map.ts";

function raw(
  options: Record<string, unknown[]>,
  positionals: unknown[] = [],
) {
  return { options, positionals };
}

function messagesOf(
  result: { success: boolean; error?: { issues: { message: string }[] } },
): string[] {
  return result.success
    ? []
    : result.error!.issues.map((issue) => issue.message);
}

Deno.test("time-map accepts a departure search with durations and defaults", () => {
  const parsed = timeMapCommand.argsSchema.parse(raw({
    from: ["51.507,-0.128"],
    "travel-time": ["30m"],
    mode: ["walking"],
  }));
  assert(parsed.kind === "search");
  assertEquals(parsed.travelTime, 1800);
  assertEquals(parsed.search.direction, "departure");
  assertEquals(parsed.search.point, { lat: 51.507, lng: -0.128 });
  assert(!Number.isNaN(Date.parse(parsed.search.time)), "defaults to now");
});

Deno.test("time-map rejects giving both --from and --to", () => {
  const result = timeMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    to: ["51.6,-0.2"],
    "travel-time": ["30m"],
    mode: ["walking"],
  }));
  assertFalse(result.success);
  assert(
    messagesOf(result).some((message) =>
      message.includes("--from and --to are mutually exclusive")
    ),
  );
});

Deno.test("time-map rejects --depart together with --arrive", () => {
  const result = timeMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    depart: ["now"],
    arrive: ["now"],
    "travel-time": ["30m"],
    mode: ["walking"],
  }));
  assertFalse(result.success);
  assert(
    messagesOf(result).some((message) =>
      message.includes("--depart and --arrive are mutually exclusive")
    ),
  );
});

Deno.test("time-map rejects --arrive on a departure search", () => {
  const result = timeMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    arrive: ["now"],
    "travel-time": ["30m"],
    mode: ["walking"],
  }));
  assertFalse(result.success);
  assert(
    messagesOf(result).some((message) =>
      message.includes("--arrive cannot be combined with --from")
    ),
  );
});

Deno.test("time-map rejects out-of-range coordinates", () => {
  for (const value of ["91,-0.1", "51.5,181", "-91,-0.1"]) {
    const result = timeMapCommand.argsSchema.safeParse(raw({
      from: [value],
      "travel-time": ["30m"],
      mode: ["walking"],
    }));
    assertFalse(result.success, `accepted coordinates ${value}`);
  }
});

Deno.test("time-map rejects malformed coordinates and durations", () => {
  const badCoords = timeMapCommand.argsSchema.safeParse(raw({
    from: ["not-coordinates"],
    "travel-time": ["30m"],
    mode: ["walking"],
  }));
  assertFalse(badCoords.success);
  const badDuration = timeMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    "travel-time": ["fortnight"],
    mode: ["walking"],
  }));
  assertFalse(badDuration.success);
});

Deno.test("time-map enforces travel time limits", () => {
  const tooShort = timeMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    "travel-time": ["30"],
    mode: ["walking"],
  }));
  assertFalse(tooShort.success);
  const tooLong = timeMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    "travel-time": ["5h"],
    mode: ["walking"],
  }));
  assertFalse(tooLong.success);
  assert(
    messagesOf(tooLong).some((message) => message.includes("14400")),
  );
});

Deno.test("time-map restricts extended modes to the POST endpoint", () => {
  const rejected = timeMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    "travel-time": ["30m"],
    mode: ["bus"],
  }));
  assertFalse(rejected.success);
  const accepted = timeMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    "travel-time": ["30m"],
    mode: ["bus"],
    geojson: [true],
  }));
  assert(accepted.success);
});

Deno.test("time-map rejects mixing --request with search flags", () => {
  const result = timeMapCommand.argsSchema.safeParse(raw({
    request: ["body.json"],
    from: ["51.5,-0.1"],
  }));
  assertFalse(result.success);
  assert(
    messagesOf(result).some((message) =>
      message.includes("--from cannot be combined with --request")
    ),
  );
});

Deno.test("time-map rejects unknown options and repeated options", () => {
  const unknown = timeMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    "travel-time": ["30m"],
    mode: ["walking"],
    turbo: [true],
  }));
  assertFalse(unknown.success);
  const repeated = timeMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1", "51.6,-0.2"],
    "travel-time": ["30m"],
    mode: ["walking"],
  }));
  assertFalse(repeated.success);
  assert(
    messagesOf(repeated).some((message) =>
      message.includes("may only be given once")
    ),
  );
});

Deno.test("routes requires both endpoints and one time direction", () => {
  const missing = routesCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    mode: ["driving"],
  }));
  assertFalse(missing.success);
  assert(
    messagesOf(missing).some((message) =>
      message.includes("missing required option --to")
    ),
  );
  const both = routesCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    to: ["51.6,-0.2"],
    mode: ["driving"],
    depart: ["now"],
    arrive: ["now"],
  }));
  assertFalse(both.success);
  const arrival = routesCommand.argsSchema.parse(raw({
    from: ["51.5,-0.1"],
    to: ["51.6,-0.2"],
    mode: ["driving"],
    arrive: ["2026-09-01T09:00:00Z"],
  }));
  assert(arrival.kind === "search");
  assertEquals(arrival.time, { arrival_time: "2026-09-01T09:00:00Z" });
});

Deno.test("distance-map parses km distances and enforces the range", () => {
  const parsed = distanceMapCommand.argsSchema.parse(raw({
    from: ["51.5,-0.1"],
    "travel-distance": ["5km"],
    mode: ["cycling"],
  }));
  assert(parsed.kind === "search");
  assertEquals(parsed.travelDistance, 5000);
  const tooShort = distanceMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    "travel-distance": ["50"],
    mode: ["cycling"],
  }));
  assertFalse(tooShort.success);
  const badMode = distanceMapCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    "travel-distance": ["5km"],
    mode: ["public_transport"],
  }));
  assertFalse(badMode.success, "distance-map has no public_transport mode");
});

Deno.test("time-filter-fast labels locations and rejects duplicates", () => {
  const parsed = timeFilterFastCommand.argsSchema.parse(raw({
    to: ["51.5,-0.1"],
    location: ["home=51.6,-0.2", "51.7,-0.3"],
    "travel-time": ["1h"],
    mode: ["public_transport"],
  }));
  assert(parsed.kind === "search");
  assertEquals(parsed.locations.map((location) => location.id), [
    "home",
    "51.7,-0.3",
  ]);
  assertEquals(parsed.properties, ["travel_time"]);
  const duplicate = timeFilterFastCommand.argsSchema.safeParse(raw({
    to: ["51.5,-0.1"],
    location: ["51.6,-0.2", "51.6,-0.2"],
    "travel-time": ["1h"],
    mode: ["public_transport"],
  }));
  assertFalse(duplicate.success);
  const slowMode = timeFilterFastCommand.argsSchema.safeParse(raw({
    to: ["51.5,-0.1"],
    location: ["51.6,-0.2"],
    "travel-time": ["1h"],
    mode: ["cycling"],
  }));
  assertFalse(slowMode.success, "fast endpoints reject non-fast modes");
});

Deno.test("h3 accepts cell centroids and validates resolution", () => {
  const cell = h3Command.argsSchema.parse(raw({
    from: ["87283472bffffff"],
    "travel-time": ["30m"],
    mode: ["walking"],
    resolution: ["8"],
  }));
  assert(cell.kind === "search");
  assertEquals(cell.search.point, { h3_centroid: "87283472bffffff" });
  const coords = h3Command.argsSchema.parse(raw({
    from: ["51.5,-0.1"],
    "travel-time": ["30m"],
    mode: ["walking"],
    resolution: ["8"],
  }));
  assert(coords.kind === "search");
  assertEquals(coords.search.point, { lat: 51.5, lng: -0.1 });
  const badResolution = h3Command.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    "travel-time": ["30m"],
    mode: ["walking"],
    resolution: ["13"],
  }));
  assertFalse(badResolution.success);
  const missingResolution = h3Command.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    "travel-time": ["30m"],
    mode: ["walking"],
  }));
  assertFalse(missingResolution.success);
});

Deno.test("postcode-districts bounds the reachable threshold", () => {
  const tooLarge = postcodeDistrictsCommand.argsSchema.safeParse(raw({
    from: ["51.5,-0.1"],
    "travel-time": ["30m"],
    mode: ["driving"],
    threshold: ["1.5"],
  }));
  assertFalse(tooLarge.success);
  const parsed = postcodeDistrictsCommand.argsSchema.parse(raw({
    from: ["51.5,-0.1"],
    "travel-time": ["30m"],
    mode: ["driving"],
    threshold: ["0.25"],
    property: ["coverage", "travel_time_all"],
  }));
  assert(parsed.kind === "search");
  assertEquals(parsed.threshold, 0.25);
  assertEquals(parsed.properties, ["coverage", "travel_time_all"]);
});

Deno.test("geocode requires a query and bounds four numbers", () => {
  const missingQuery = geocodeCommand.argsSchema.safeParse(raw({}));
  assertFalse(missingQuery.success);
  const badBounds = geocodeCommand.argsSchema.safeParse(raw({
    bounds: ["1,2,3"],
  }, ["London"]));
  assertFalse(badBounds.success);
  const parsed = geocodeCommand.argsSchema.parse(raw({
    country: ["GB", "FR"],
    limit: ["5"],
    bounds: ["54.1,4.0,71.1,31.8"],
  }, ["London"]));
  assertEquals(parsed.query, "London");
  assertEquals(parsed.countries, ["GB", "FR"]);
  assertEquals(parsed.limit, 5);
});

Deno.test("environment requires credentials and defaults the API URL", () => {
  const missing = envSchema.safeParse({});
  assertFalse(missing.success);
  assert(
    messagesOf(missing).some((message) =>
      message.includes("TRAVELTIME_APP_ID")
    ),
  );
  const parsed = envSchema.parse({
    TRAVELTIME_APP_ID: "app",
    TRAVELTIME_API_KEY: "key",
  });
  assertEquals(parsed.TRAVELTIME_API_URL, "https://api.traveltimeapp.com");
  const badUrl = envSchema.safeParse({
    TRAVELTIME_APP_ID: "app",
    TRAVELTIME_API_KEY: "key",
    TRAVELTIME_API_URL: "not a url",
  });
  assertFalse(badUrl.success);
});
