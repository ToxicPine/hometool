import { test } from "bun:test";
import { assertEquals } from "../../../tests/assert.ts";
import type { z } from "zod";
import { search } from "../commands/search.ts";
import { searchMap } from "../commands/search_map.ts";
import { searchListings } from "../lib/property_search_api.ts";
import { fixture, mockClient } from "./helpers.ts";

type RawOptions = Record<string, (string | true)[]>;

function parseSearch(options: RawOptions) {
  return search.argsSchema.safeParse({ options, positionals: [] });
}

test("both search commands send the live buy auction exclusion", async () => {
  // Recorded from Filters > Don't show > Auction property on Rightmove.
  // Exercise argument validation through to the request: accepting an API
  // string alone would miss a CLI vocabulary regression.
  const inputs = [
    search.argsSchema.parse({
      options: { location: ["region:85329"], "dont-show": ["auction"] },
      positionals: [],
    }),
    searchMap.argsSchema.parse({
      options: { region: ["areas.geojson"], "dont-show": ["auction"] },
      positionals: ["out.geojson"],
    }),
  ];
  for (const { filters } of inputs) {
    const client = mockClient((url) => {
      assertEquals(url.searchParams.get("channel"), "BUY");
      assertEquals(url.searchParams.get("dontShow"), "auction");
      assertEquals(url.searchParams.get("mustHave"), null);
      return new Response(fixture("search_response.json"));
    });
    await searchListings(client, "REGION^85329", 0, filters);
  }

  const rent = parseSearch({
    location: ["region:85329"],
    channel: ["rent"],
    "dont-show": ["auction"],
  });
  assertEquals(issue(rent).path.startsWith("options.dont-show"), true);
  assertEquals(issue(rent).message.includes("--channel rent"), true);
});

// The runner labels issues by option, so the path is half the message.
function issue(parsed: z.ZodSafeParseResult<unknown>): {
  path: string;
  message: string;
} {
  if (parsed.success) {
    throw new Error("expected the arguments to be rejected");
  }
  const [first] = parsed.error.issues;
  const path = [...first.path];
  // an issue about one occurrence is an issue about the option
  while (typeof path.at(-1) === "number") {
    path.pop();
  }
  return { path: path.map(String).join("."), message: first.message };
}

test("a search without --channel searches the buy channel", () => {
  const parsed = parseSearch({ location: ["region:274"] });
  if (!parsed.success) {
    throw new Error("expected the arguments to parse");
  }
  assertEquals(parsed.data.filters.channel, "BUY");
  assertEquals(parsed.data.page, 1);
  assertEquals(parsed.data.pages, 1);
});

test("--location is parsed into a specifier where it is given", () => {
  const parsed = parseSearch({ location: ["point:0.1218,52.2053"] });
  if (!parsed.success) {
    throw new Error("expected the arguments to parse");
  }
  assertEquals(parsed.data.location, {
    kind: "point",
    longitude: 0.1218,
    latitude: 52.2053,
  });
  assertEquals(issue(parseSearch({ location: ["cambridge"] })), {
    path: "options.location",
    message:
      'location "cambridge" is not a <form>:<value> specifier or raw TYPE^ID identifier',
  });
});

test("a search area is asked for once, in one of the two ways", () => {
  assertEquals(
    issue(parseSearch({})).message,
    "provide --location, or one or more --region options",
  );
  assertEquals(
    issue(parseSearch({ location: ["region:274"], region: ["areas.json"] }))
      .message,
    "provide either --location or --region options, not both: a search covers one area or the other",
  );
});

test("a rent search cannot ask about sold-STC either way", () => {
  assertEquals(
    issue(
      parseSearch({
        location: ["region:274"],
        channel: ["rent"],
        "include-sstc": ["false"],
      }),
    ),
    {
      path: "options.include-sstc",
      message: "option --include-sstc only applies to --channel buy",
    },
  );
  // absent is not the same answer, and defaults to no
  const parsed = parseSearch({ location: ["region:274"], channel: ["rent"] });
  if (!parsed.success) {
    throw new Error("expected the arguments to parse");
  }
  assertEquals(parsed.data.filters, {
    channel: "RENT",
    includeLetAgreed: false,
    minPrice: undefined,
    maxPrice: undefined,
    minBedrooms: undefined,
    maxBedrooms: undefined,
    propertyTypes: [],
    maxDaysSinceAdded: undefined,
    keywords: [],
    mustHave: [],
    dontShow: [],
    sortType: undefined,
    radius: undefined,
  });
});

test("pages are counted from one", () => {
  assertEquals(issue(parseSearch({ location: ["region:274"], page: ["0"] })), {
    path: "options.page",
    message: "option --page must be at least 1",
  });
  assertEquals(
    issue(parseSearch({ location: ["region:274"], pages: ["0"] })).message,
    "option --pages must be at least 1",
  );
});

test("the radius reaches the wire only where it means something", () => {
  const typed = parseSearch({ location: ["region:274"], radius: ["3"] });
  const drawn = parseSearch({
    location: ["saved-perimeter:lakes"],
    radius: ["3"],
  });
  if (!typed.success || !drawn.success) {
    throw new Error("expected the arguments to parse");
  }
  assertEquals(typed.data.filters.radius, 3);
  assertEquals(drawn.data.filters.radius, undefined);
  // still available to size a point's circle
  assertEquals(drawn.data.radius, 3);
});

test("search-map needs a region and counts pages from one", () => {
  const parsed = searchMap.argsSchema.safeParse({
    options: {},
    positionals: ["out.json"],
  });
  assertEquals(issue(parsed), {
    path: "options.region",
    message: "expected at least one --region (-r) option",
  });
  assertEquals(
    issue(
      searchMap.argsSchema.safeParse({
        options: { region: ["areas.json"], "max-pages": ["0"] },
        positionals: ["out.json"],
      }),
    ).message,
    "option --max-pages must be at least 1",
  );
});
