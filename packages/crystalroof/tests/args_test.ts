import { assert, assertEquals, assertMatch } from "@std/assert";
import { z } from "zod";
import type { RawArgs } from "@hometool/cli/command";
import { commands } from "../registry.ts";
import { envSchema } from "../lib/env.ts";
import { raw } from "./helpers.ts";

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function expectRejected(
  commandName: keyof typeof commands,
  rawArgs: RawArgs,
  messagePattern: RegExp,
) {
  const result = commands[commandName].argsSchema.safeParse(rawArgs);
  assert(
    !result.success,
    `${commandName} unexpectedly accepted ${JSON.stringify(rawArgs)}`,
  );
  const messages = result.error.issues.map((issue) => issue.message).join("\n");
  assertMatch(messages, messagePattern);
}

function expectAccepted(commandName: keyof typeof commands, rawArgs: RawArgs) {
  const result = commands[commandName].argsSchema.safeParse(rawArgs);
  assert(
    result.success,
    `${commandName} rejected ${JSON.stringify(rawArgs)}: ${
      result.success ? "" : z.prettifyError(result.error)
    }`,
  );
  return result.data;
}

Deno.test("location accepts postcodes, coordinates and UPRNs", () => {
  for (
    const location of [
      "W60WW",
      "W6 0WW",
      "w6 0ww",
      "EC1A 1BB",
      "51.496105,-0.242921",
      "51.5, -0.24",
      "uprn34134534",
      "UPRN34134534",
    ]
  ) {
    expectAccepted("deprivation", raw([location]));
  }
});

Deno.test("location rejects malformed input", () => {
  expectRejected("deprivation", raw(["not a postcode"]), /not a full UK/);
  expectRejected("deprivation", raw(["W60W"]), /not a full UK/);
  expectRejected("deprivation", raw(["uprn"]), /not a full UK/);
  expectRejected("deprivation", raw(["51.5"]), /not a full UK/);
  expectRejected(
    "deprivation",
    raw(["95.0,-0.24"]),
    /latitude .* out of range/,
  );
  expectRejected(
    "deprivation",
    raw(["51.5,-190.0"]),
    /longitude .* out of range/,
  );
});

Deno.test("location argument is required and must be single", () => {
  expectRejected("deprivation", raw([]), /exactly one <location>/);
  expectRejected("deprivation", raw(["W60WW", "SW1A1AA"]), /exactly one/);
});

Deno.test("undeclared options are rejected", () => {
  expectRejected(
    "deprivation",
    raw(["W60WW"], { bogus: ["1"] }),
    /Unrecognized key/,
  );
});

Deno.test("postcode-details rejects UPRNs", () => {
  expectAccepted("postcode-details", raw(["W60WW"]));
  expectAccepted("postcode-details", raw(["51.5,-0.24"]));
  expectRejected(
    "postcode-details",
    raw(["uprn34134534"]),
    /does not accept UPRNs/,
  );
});

Deno.test("census validates dataset names", () => {
  expectAccepted("census", raw(["tenure", "W60WW"]));
  expectRejected("census", raw(["not-a-dataset", "W60WW"]), /unknown dataset/);
  expectRejected("census", raw(["tenure"]), /exactly two arguments/);
});

Deno.test("census rejects impossible dataset and area-type combinations", () => {
  expectAccepted("census", raw(["tenure", "W60WW"], { "area-type": ["oa"] }));
  expectAccepted(
    "census",
    raw(["sexual-orientation", "W60WW"], { "area-type": ["msoa"] }),
  );
  expectRejected(
    "census",
    raw(["sexual-orientation", "W60WW"], { "area-type": ["oa"] }),
    /accepts --area-type values msoa, lad, region, country/,
  );
  expectRejected(
    "census",
    raw(["gender-identity-detailed", "W60WW"], { "area-type": ["msoa"] }),
    /accepts --area-type values lad, region, country/,
  );
  expectRejected(
    "census",
    raw(["tenure", "W60WW"], { "area-type": ["galaxy"] }),
    /accepts --area-type values/,
  );
});

Deno.test("crime commands validate area types and months", () => {
  expectAccepted("crime-rate", raw(["W60WW"], { "area-type": ["lad"] }));
  expectRejected(
    "crime-rate",
    raw(["W60WW"], { "area-type": ["region"] }),
    /must be one of: lsoa, lad/,
  );
  expectAccepted("crime-history", raw(["W60WW"], { "area-type": ["region"] }));
  expectAccepted("crime-monthly", raw(["W60WW"], { month: ["latest"] }));
  expectAccepted("crime-monthly", raw(["W60WW"], { month: ["2024-06"] }));
  // The vendored enum is frozen at codegen time; months published after its
  // newest entry must pass, since the server owns the moving upper bound —
  // but only as far as the month we are in.
  expectAccepted("crime-monthly", raw(["W60WW"], { month: [currentMonth()] }));
  expectRejected(
    "crime-monthly",
    raw(["W60WW"], { month: ["2099-01"] }),
    /up to the current month/,
  );
  expectRejected(
    "crime-monthly",
    raw(["W60WW"], { month: ["2005-01"] }),
    /"latest" or a month in YYYY-MM format from/,
  );
  expectRejected(
    "crime-monthly",
    raw(["W60WW"], { month: ["June 2024"] }),
    /YYYY-MM/,
  );
  expectRejected(
    "crime-monthly",
    raw(["W60WW"], { month: ["2024-13"] }),
    /YYYY-MM/,
  );
});

Deno.test("an unknown dataset with --area-type reports the dataset, not a crash", () => {
  expectRejected(
    "census",
    raw(["not-a-dataset", "W60WW"], { "area-type": ["oa"] }),
    /unknown dataset/,
  );
});

Deno.test("crime-nearby validates its radius", () => {
  expectAccepted(
    "crime-nearby",
    raw(["W60WW"], { radius: ["3500"], "counts-only": [true] }),
  );
  expectRejected(
    "crime-nearby",
    raw(["W60WW"], { radius: ["3501"] }),
    /between 0 and 3500/,
  );
  expectRejected(
    "crime-nearby",
    raw(["W60WW"], { radius: ["12.5"] }),
    /between 0 and 3500/,
  );
});

Deno.test("filter options accept repeats and comma lists, reject junk", () => {
  expectAccepted(
    "restaurants",
    raw(["W60WW"], { "business-type": ["pubBarNightclub"] }),
  );
  expectAccepted(
    "schools",
    raw(["W60WW"], { phase: ["primary,secondary"], gender: ["mixed"] }),
  );
  expectAccepted(
    "london-stations",
    raw(["W60WW"], { mode: ["tube", "dlr"] }),
  );
  expectRejected(
    "restaurants",
    raw(["W60WW"], { "business-type": ["nightclub"] }),
    /allowed: restaurantCafeCanteen/,
  );
  expectRejected(
    "schools",
    raw(["W60WW"], { phase: ["primary,primary"] }),
    /duplicate values/,
  );
  expectRejected(
    "green-spaces",
    raw(["W60WW"], { type: ["golfCourse,"] }),
    /empty value/,
  );
  // Whitespace around commas is trimmed, like every comma list here.
  expectAccepted(
    "schools",
    raw(["W60WW"], { phase: ["primary, secondary"] }),
  );
});

Deno.test("tile coordinates must be plain decimal digits", () => {
  // Number("") is 0 and Number("0x10") is 16; neither may pass as a tile.
  for (const bad of ["", " ", "0x10", "1e2", "+3"]) {
    expectRejected(
      "planning-tile",
      raw(["17", bad, "43587"]),
      /non-negative integer/,
    );
  }
});

Deno.test("groceries filters on store type and hygiene rating", () => {
  expectAccepted(
    "groceries",
    raw(["W60WW"], {
      "business-type": ["retailersSupermarketsHypermarkets,retailersOther"],
      rating: ["veryGood"],
    }),
  );
  expectRejected(
    "groceries",
    raw(["W60WW"], { "business-type": ["corner-shop"] }),
    /allowed: retailersSupermarketsHypermarkets, retailersOther/,
  );
  expectRejected(
    "groceries",
    raw(["W60WW"], { rating: ["excellent"] }),
    /allowed: veryGood/,
  );
});

Deno.test("limit must be an integer in range", () => {
  expectAccepted("groceries", raw(["W60WW"], { limit: ["0"] }));
  expectAccepted("groceries", raw(["W60WW"], { limit: ["100"] }));
  expectRejected(
    "groceries",
    raw(["W60WW"], { limit: ["101"] }),
    /between 0 and 100/,
  );
  expectRejected(
    "groceries",
    raw(["W60WW"], { limit: ["many"] }),
    /between 0 and 100/,
  );
});

Deno.test("flood-risk validates the api version", () => {
  expectAccepted("flood-risk", raw(["W60WW"]));
  expectAccepted("flood-risk", raw(["W60WW"], { "api-version": ["1"] }));
  expectRejected(
    "flood-risk",
    raw(["W60WW"], { "api-version": ["3"] }),
    /must be one of: 1, 2/,
  );
});

Deno.test("council-tax requires a plausible address", () => {
  expectAccepted(
    "council-tax",
    raw(["Flat 1, Invermead Close, London, W6 0WW"]),
  );
  expectRejected("council-tax", raw([]), /exactly one <address>/);
  expectRejected("council-tax", raw(["x"]), /full property address/);
});

Deno.test("council-tax rejects an address that would rewrite the request", () => {
  // The address is the last path segment, so these would turn the tail of it
  // into query parameters or another segment.
  for (
    const address of [
      "Flat 1?, Invermead Close, London",
      "Flat 1#2, Invermead Close, London",
      "Flat 1/2, Invermead Close, London",
    ]
  ) {
    expectRejected("council-tax", raw([address]), /cannot contain \?, # or \//);
  }
});

Deno.test("planning validates filters and ranges", () => {
  expectAccepted(
    "planning",
    raw(["W60WW"], {
      status: ["approved,pending"],
      type: ["full"],
      "updated-within-days": ["30"],
      documents: [true],
      limit: ["20"],
    }),
  );
  expectRejected(
    "planning",
    raw(["W60WW"], { status: ["done"] }),
    /allowed: approved, refused, pending/,
  );
  expectRejected(
    "planning",
    raw(["W60WW"], { "updated-within-days": ["5"] }),
    /between 7 and 36500/,
  );
});

Deno.test("planning-details validates the application id", () => {
  expectAccepted(
    "planning-details",
    raw(["412d4ea97ea12574b24706899f257ebc"]),
  );
  expectRejected(
    "planning-details",
    raw(["ids/../with/slashes"]),
    /planning application id/,
  );
});

Deno.test("planning-tile validates tile coordinates against the zoom level", () => {
  expectAccepted("planning-tile", raw(["17", "65444", "43587"]));
  expectRejected("planning-tile", raw(["17", "65444"]), /exactly three/);
  expectRejected(
    "planning-tile",
    raw(["12", "100", "100"]),
    /zoom must be between 13 and 20/,
  );
  expectRejected(
    "planning-tile",
    raw(["13", "8192", "0"]),
    /does not exist at zoom 13/,
  );
  expectRejected(
    "planning-tile",
    raw(["17", "-1", "0"]),
    /non-negative integer/,
  );
  expectRejected(
    "planning-tile",
    raw(["17", "65444", "43587"], { limit: ["15"] }),
    /multiple of 10/,
  );
  expectAccepted(
    "planning-tile",
    raw(["17", "65444", "43587"], { format: ["mvt"], limit: ["2000"] }),
  );
  expectRejected(
    "planning-tile",
    raw(["17", "65444", "43587"], { format: ["png"] }),
    /--format must be one of: json, mvt/,
  );
});

Deno.test("overlay commands validate variant and radius", () => {
  expectAccepted(
    "overlay-crime",
    raw(["W60WW"], { variant: ["burglary"], radius: ["1500"] }),
  );
  expectRejected(
    "overlay-crime",
    raw(["W60WW"], { variant: ["jaywalking"] }),
    /--variant must be one of/,
  );
  expectRejected(
    "overlay-flood",
    raw(["W60WW"], { radius: ["1234"] }),
    /--radius must be one of: 1000, 1500, 2000/,
  );
  expectAccepted("overlay-noise", raw(["W60WW"], { variant: ["rail"] }));
});

Deno.test("environment requires an API key and a valid URL", () => {
  const missing = envSchema.safeParse({});
  assert(!missing.success);
  assertMatch(
    missing.error.issues[0].message,
    /set CRYSTALROOF_API_KEY/,
  );
  const empty = envSchema.safeParse({ CRYSTALROOF_API_KEY: "" });
  assert(!empty.success);
  const badUrl = envSchema.safeParse({
    CRYSTALROOF_API_KEY: "k",
    CRYSTALROOF_API_URL: "not a url",
  });
  assert(!badUrl.success);
  const parsed = envSchema.parse({ CRYSTALROOF_API_KEY: "k", UNRELATED: "x" });
  assertEquals(
    parsed.CRYSTALROOF_API_URL,
    "https://crystalroof.co.uk/customer-api",
  );
});
