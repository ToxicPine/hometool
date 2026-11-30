import { test } from "bun:test";
import { assert, assertEquals, assertFalse } from "../../../tests/assert.ts";
import type { z } from "zod";
import { parseArgv } from "@hometool/cli/main";
import { envSchema } from "../lib/env.ts";
import { distanceMapCommand } from "../commands/distance_map.ts";
import { geocodeCommand } from "../commands/geocoding.ts";
import { h3Command } from "../commands/grid.ts";
import { postcodeDistrictsCommand } from "../commands/postcodes.ts";
import { routesCommand } from "../commands/routes.ts";
import { timeFilterFastCommand } from "../commands/time_filter_fast.ts";
import { timeMapCommand } from "../commands/time_map.ts";

function raw(options: Record<string, unknown[]>, positionals: unknown[] = []) {
  return { options, positionals };
}

function messagesOf(result: z.ZodSafeParseResult<unknown>): string[] {
  assert(!result.success, "expected the arguments to be rejected");
  return result.error.issues.map((issue) => issue.message);
}

test("time-map accepts a departure search with durations and defaults", () => {
  const parsed = timeMapCommand.argsSchema.parse(
    raw({
      from: ["51.507,-0.128"],
      "travel-time": ["30m"],
      mode: ["walking"],
    }),
  );
  assertEquals(parsed.travelTime, 1800);
  assertEquals(parsed.search.direction, "departure");
  assertEquals(parsed.search.point, { lat: 51.507, lng: -0.128 });
  assert(!Number.isNaN(Date.parse(parsed.search.time)), "defaults to now");
  assertEquals(parsed.id, "time-map:departure:51.507,-0.128:walking:1800:now");
});

test("time-map rejects giving both --from and --to", () => {
  const result = timeMapCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      to: ["51.6,-0.2"],
      "travel-time": ["30m"],
      mode: ["walking"],
    }),
  );
  assertFalse(result.success);
  assert(
    messagesOf(result).some((message) =>
      message.includes("--from and --to are mutually exclusive"),
    ),
  );
});

test("time-map rejects --depart together with --arrive", () => {
  const result = timeMapCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      depart: ["now"],
      arrive: ["now"],
      "travel-time": ["30m"],
      mode: ["walking"],
    }),
  );
  assertFalse(result.success);
  assert(
    messagesOf(result).some((message) =>
      message.includes("--depart and --arrive are mutually exclusive"),
    ),
  );
});

test("time-map rejects --arrive on a departure search", () => {
  const result = timeMapCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      arrive: ["now"],
      "travel-time": ["30m"],
      mode: ["walking"],
    }),
  );
  assertFalse(result.success);
  assert(
    messagesOf(result).some((message) =>
      message.includes("--arrive cannot be combined with --from"),
    ),
  );
});

test("time-map rejects out-of-range coordinates", () => {
  for (const value of ["91,-0.1", "51.5,181", "-91,-0.1"]) {
    const result = timeMapCommand.argsSchema.safeParse(
      raw({
        from: [value],
        "travel-time": ["30m"],
        mode: ["walking"],
      }),
    );
    assertFalse(result.success, `accepted coordinates ${value}`);
  }
});

test("time-map rejects malformed coordinates and durations", () => {
  const badCoords = timeMapCommand.argsSchema.safeParse(
    raw({
      from: ["not-coordinates"],
      "travel-time": ["30m"],
      mode: ["walking"],
    }),
  );
  assertFalse(badCoords.success);
  const badDuration = timeMapCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      "travel-time": ["fortnight"],
      mode: ["walking"],
    }),
  );
  assertFalse(badDuration.success);
});

// Every endpoint requires a timezone; a naive local time must fail here,
// not at (or past) the server.
test("time-map rejects a timestamp without a timezone", () => {
  const naive = timeMapCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      "travel-time": ["30m"],
      mode: ["walking"],
      depart: ["2026-09-01T08:30:00"],
    }),
  );
  assertFalse(naive.success);
  const zoned = timeMapCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      "travel-time": ["30m"],
      mode: ["walking"],
      depart: ["2026-09-01T08:30:00+01:00"],
    }),
  );
  assert(zoned.success);
});

test("time-map enforces travel time limits", () => {
  const tooShort = timeMapCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      "travel-time": ["30"],
      mode: ["walking"],
    }),
  );
  assertFalse(tooShort.success);
  const tooLong = timeMapCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      "travel-time": ["5h"],
      mode: ["walking"],
    }),
  );
  assertFalse(tooLong.success);
  assert(messagesOf(tooLong).some((message) => message.includes("14400")));
});

test("routes requires both endpoints and one time direction", () => {
  const missing = routesCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      mode: ["driving"],
    }),
  );
  assertFalse(missing.success);
  assert(
    messagesOf(missing).some((message) =>
      message.includes("missing required option --to"),
    ),
  );
  const both = routesCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      to: ["51.6,-0.2"],
      mode: ["driving"],
      depart: ["now"],
      arrive: ["now"],
    }),
  );
  assertFalse(both.success);
  const arrival = routesCommand.argsSchema.parse(
    raw({
      from: ["51.5,-0.1"],
      to: ["51.6,-0.2"],
      mode: ["driving"],
      arrive: ["2026-09-01T09:00:00Z"],
    }),
  );
  assertEquals(arrival.time, { arrival_time: "2026-09-01T09:00:00Z" });
});

test("distance-map parses km distances and enforces the range", () => {
  const parsed = distanceMapCommand.argsSchema.parse(
    raw({
      from: ["51.5,-0.1"],
      "travel-distance": ["5km"],
      mode: ["cycling"],
    }),
  );
  assertEquals(parsed.travelDistance, 5000);
  const tooShort = distanceMapCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      "travel-distance": ["50"],
      mode: ["cycling"],
    }),
  );
  assertFalse(tooShort.success);
  const badMode = distanceMapCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      "travel-distance": ["5km"],
      mode: ["public_transport"],
    }),
  );
  assertFalse(badMode.success, "distance-map has no public_transport mode");
});

test("time-filter-fast labels locations and rejects duplicates", () => {
  const parsed = timeFilterFastCommand.argsSchema.parse(
    raw({
      to: ["51.5,-0.1"],
      location: ["home=51.6,-0.2", "51.7,-0.3"],
      "travel-time": ["1h"],
      mode: ["public_transport"],
    }),
  );
  assertEquals(
    parsed.locations.map((location) => location.id),
    ["home", "51.7,-0.3"],
  );
  assertEquals(parsed.properties, ["travel_time"]);
  const duplicate = timeFilterFastCommand.argsSchema.safeParse(
    raw({
      to: ["51.5,-0.1"],
      location: ["51.6,-0.2", "51.6,-0.2"],
      "travel-time": ["1h"],
      mode: ["public_transport"],
    }),
  );
  assertFalse(duplicate.success);
  const slowMode = timeFilterFastCommand.argsSchema.safeParse(
    raw({
      to: ["51.5,-0.1"],
      location: ["51.6,-0.2"],
      "travel-time": ["1h"],
      mode: ["cycling"],
    }),
  );
  assertFalse(slowMode.success, "fast endpoints reject non-fast modes");
});

test("h3 accepts cell centroids and validates resolution", () => {
  const cell = h3Command.argsSchema.parse(
    raw({
      from: ["87283472bffffff"],
      "travel-time": ["30m"],
      mode: ["walking"],
      resolution: ["8"],
    }),
  );
  assertEquals(cell.search.point, { h3_centroid: "87283472bffffff" });
  const coords = h3Command.argsSchema.parse(
    raw({
      from: ["51.5,-0.1"],
      "travel-time": ["30m"],
      mode: ["walking"],
      resolution: ["8"],
    }),
  );
  assertEquals(coords.search.point, { lat: 51.5, lng: -0.1 });
  const badResolution = h3Command.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      "travel-time": ["30m"],
      mode: ["walking"],
      resolution: ["13"],
    }),
  );
  assertFalse(badResolution.success);
  const missingResolution = h3Command.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      "travel-time": ["30m"],
      mode: ["walking"],
    }),
  );
  assertFalse(missingResolution.success);
});

test("postcode-districts bounds the reachable threshold", () => {
  const tooLarge = postcodeDistrictsCommand.argsSchema.safeParse(
    raw({
      from: ["51.5,-0.1"],
      "travel-time": ["30m"],
      mode: ["driving"],
      threshold: ["1.5"],
    }),
  );
  assertFalse(tooLarge.success);
  const parsed = postcodeDistrictsCommand.argsSchema.parse(
    raw({
      from: ["51.5,-0.1"],
      "travel-time": ["30m"],
      mode: ["driving"],
      threshold: ["0.25"],
      property: ["coverage", "travel_time_all"],
    }),
  );
  assertEquals(parsed.threshold, 0.25);
  assertEquals(parsed.properties, ["coverage", "travel_time_all"]);
});

test("geocode requires a query and bounds four numbers", () => {
  const missingQuery = geocodeCommand.argsSchema.safeParse(raw({}));
  assertFalse(missingQuery.success);
  const badBounds = geocodeCommand.argsSchema.safeParse(
    raw(
      {
        bounds: ["1,2,3"],
      },
      ["London"],
    ),
  );
  assertFalse(badBounds.success);
  const parsed = geocodeCommand.argsSchema.parse(
    raw(
      {
        country: ["GB", "FR"],
        limit: ["5"],
        bounds: ["54.1,4.0,71.1,31.8"],
      },
      ["London"],
    ),
  );
  assertEquals(parsed.query, "London");
  assertEquals(parsed.countries, ["GB", "FR"]);
  assertEquals(parsed.limit, 5);
});

// A bounding box the API would reject is a typo, and saying so here beats
// spending a request to be told the same thing.
test("geocode rejects bounds that are out of range or inverted", () => {
  for (const bounds of [
    "999,-500,1000,500",
    "51.6,-0.2,51.4,0.1",
    "51.4,0.1,51.6,-0.2",
    "51.4,-0.2,51.4,0.1",
    "51.4,-0.2,51.6",
    "51.4,-0.2,51.6,0.1,2",
    "51.4,-0.2,51.6,",
    "north,-0.2,51.6,0.1",
  ]) {
    const result = geocodeCommand.argsSchema.safeParse(
      raw({ bounds: [bounds] }, ["London"]),
    );
    assertFalse(result.success, `accepted bounds ${bounds}`);
  }
  const parsed = geocodeCommand.argsSchema.parse(
    raw({ bounds: ["-33.9,18.3,-33.8,18.5"] }, ["Cape Town"]),
  );
  assertEquals(parsed.bounds, "-33.9,18.3,-33.8,18.5");
});

// --limit is bounded where it is parsed, so an unusable value is a usage
// error rather than a request the API refuses.
test("geocode bounds --limit to the documented range", () => {
  for (const limit of ["0", "51", "2.5", "-1"]) {
    const result = geocodeCommand.argsSchema.safeParse(
      raw({ limit: [limit] }, ["London"]),
    );
    assertFalse(result.success, `accepted limit ${limit}`);
    assert(
      messagesOf(result).some((message) =>
        message.includes("between 1 and 50"),
      ),
    );
  }
  assertEquals(
    geocodeCommand.argsSchema.parse(raw({ limit: ["50"] }, ["London"])).limit,
    50,
  );
});

// The tokenizer hands a required option its next token whatever it looks
// like, so a negative latitude needs no equals-sign workaround.
test("a dash-leading coordinate parses as one option value", () => {
  const parsed = timeMapCommand.argsSchema.parse(
    parseArgv(
      ["--from", "-0.5,51.2", "--travel-time", "30m", "--mode", "walking"],
      timeMapCommand.options,
    ),
  );
  assertEquals(parsed.search.point, { lat: -0.5, lng: 51.2 });
  assertEquals(parsed.search.direction, "departure");
});

test("environment requires credentials and defaults the API URL", () => {
  const missing = envSchema.safeParse({});
  assertFalse(missing.success);
  assert(
    messagesOf(missing).some((message) =>
      message.includes("TRAVELTIME_APP_ID"),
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
