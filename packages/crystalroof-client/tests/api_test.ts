import { test } from "bun:test";
import { assertEquals, assertRejects } from "../../../tests/assert.ts";
import {
  fetchAutosuggest,
  fetchCrime,
  fetchNearbyCrime,
  fetchSection,
  sectionPaths,
} from "../lib/api.ts";
import {
  crimeMonthSchema,
  crimeWindowMonthsSchema,
} from "../lib/crime_month.ts";
import { postcodeSchema } from "../lib/postcode.ts";
import {
  crimeFixture,
  nearbyCrimeFixture,
  sectionFixtures,
} from "./fixtures.ts";
import { jsonData, testClient } from "./helpers.ts";

const postcode = postcodeSchema.parse("W60WW");

test("every report section uses its observed postcode route", async () => {
  const requested: string[] = [];
  const client = testClient((input) => {
    requested.push(String(input));
    const section = Object.entries(sectionPaths).find(([, path]) =>
      String(input).includes(path),
    )?.[0] as keyof typeof sectionFixtures;
    return Promise.resolve(jsonData(sectionFixtures[section]));
  });
  for (const section of Object.keys(
    sectionPaths,
  ) as (keyof typeof sectionPaths)[]) {
    await fetchSection(client, section, postcode);
  }
  assertEquals(
    requested,
    Object.values(sectionPaths).map(
      (path) => `https://crystalroof.invalid/data-api/${path}/W60WW`,
    ),
  );
});

test("autosuggest URL-encodes the browser search query", async () => {
  let requested = "";
  const client = testClient((input) => {
    requested = String(input);
    return Promise.resolve(jsonData([]));
  });
  await fetchAutosuggest(client, "W6 0WW");
  assertEquals(
    requested,
    "https://crystalroof.invalid/data-api/autosuggest/v2/W6%200WW",
  );
});

test("latest crime month is discovered before the data request", async () => {
  const requested: string[] = [];
  const client = testClient((input) => {
    const url = String(input);
    requested.push(url);
    if (url.includes("/report/postcode/")) {
      return Promise.resolve(
        new Response('<script>{"latestAvailableMonth":"2026-06"}</script>'),
      );
    }
    return Promise.resolve(jsonData(crimeFixture));
  });
  assertEquals(
    await fetchCrime(client, postcode, crimeMonthSchema.parse("latest")),
    crimeFixture,
  );
  assertEquals(requested, [
    "https://crystalroof.invalid/report/postcode/W60WW/crime",
    "https://crystalroof.invalid/data-api/crime/postcode/v2/2026-06/W60WW",
  ]);
});

test("explicit nearby-crime month is checked against the latest month", async () => {
  const requested: string[] = [];
  const client = testClient((input) => {
    const url = String(input);
    requested.push(url);
    if (url.includes("/report/postcode/")) {
      return Promise.resolve(
        new Response('<script>{"latestAvailableMonth":"2026-06"}</script>'),
      );
    }
    return Promise.resolve(jsonData(nearbyCrimeFixture));
  });
  await fetchNearbyCrime(
    client,
    postcode,
    crimeMonthSchema.parse("2026-05"),
    crimeWindowMonthsSchema.parse(6),
  );
  assertEquals(requested, [
    "https://crystalroof.invalid/report/postcode/W60WW/crime",
    "https://crystalroof.invalid/data-api/crime/nearby/postcode/v1/2026-05/6/W60WW",
  ]);
});

test("a month beyond Crystal Roof's latest is rejected locally", async () => {
  const requested: string[] = [];
  const client = testClient((input) => {
    const url = String(input);
    requested.push(url);
    return Promise.resolve(
      new Response('<script>{"latestAvailableMonth":"2026-06"}</script>'),
    );
  });
  const error = await assertRejects(
    () => fetchCrime(client, postcode, crimeMonthSchema.parse("2099-12")),
    Error,
    "only available through 2026-06",
  );
  assertEquals((error as { exitCode?: number }).exitCode, 2);
  assertEquals(requested, [
    "https://crystalroof.invalid/report/postcode/W60WW/crime",
  ]);
});

test("a historical-month 5xx remains an upstream failure with advice", async () => {
  const client = testClient((input) => {
    const url = String(input);
    if (url.includes("/report/postcode/")) {
      return Promise.resolve(
        new Response('<script>{"latestAvailableMonth":"2026-06"}</script>'),
      );
    }
    return Promise.resolve(new Response("broken upstream", { status: 500 }));
  });
  const error = await assertRejects(
    () => fetchCrime(client, postcode, crimeMonthSchema.parse("2026-05")),
    Error,
    "try --month latest",
  );
  assertEquals((error as { exitCode?: number }).exitCode, 1);
});
