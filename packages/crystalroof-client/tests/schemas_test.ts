import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  amenitiesSchema,
  crimeSchema,
  nearbyCrimeSchema,
  noiseSchema,
  sectionSchemas,
} from "../lib/schemas.ts";
import {
  nearbyCrimeFixture,
  sectionFixtures,
  unavailableCrimeFixture,
} from "./fixtures.ts";

Deno.test("every representative report fixture satisfies its section schema", () => {
  for (const [name, schema] of Object.entries(sectionSchemas)) {
    assert(
      schema.safeParse(sectionFixtures[name as keyof typeof sectionFixtures])
        .success,
      `${name} fixture did not satisfy its schema`,
    );
  }
});

Deno.test("country-dependent unavailable crime data is a valid response", () => {
  assertEquals(
    crimeSchema.parse(unavailableCrimeFixture),
    unavailableCrimeFixture,
  );
});

Deno.test("noise validates the observed arrays of nearby places", () => {
  const noise = structuredClone(sectionFixtures.noise);
  noise.pubsBarsClubs = [{
    distance: 10,
    latitude: 51.5,
    longitude: -0.1,
    name: "The Example",
    openingHours: null,
  }];
  noise.fireStations = [{
    distance: 20,
    latitude: 51.5,
    longitude: -0.1,
    name: "Example Fire Station",
  }];
  assert(noiseSchema.safeParse(noise).success);
});

Deno.test("numeric demographic breakdowns reject non-numeric values", () => {
  const demographics = structuredClone(sectionFixtures.demographics);
  (demographics.ethnicGroupOa as Record<string, unknown>).unexpected = "many";
  const result = sectionSchemas.demographics.safeParse(demographics);
  assert(!result.success);
  assertStringIncludes(result.error.message, "ethnicGroupOa");
});

Deno.test("amenity column arrays must remain aligned", () => {
  const amenities = structuredClone(sectionFixtures.amenities);
  amenities.fhrData.latitude.push(51.5);
  const result = amenitiesSchema.safeParse(amenities);
  assert(!result.success);
  assertStringIncludes(result.error.message, "misaligned parallel arrays");
});

Deno.test("crime availability blocks cannot mix null and populated values", () => {
  const crime = structuredClone(unavailableCrimeFixture);
  crime.crimePerYear = { years: [], region: [], lad: [], lsoa: [] };
  const result = crimeSchema.safeParse(crime);
  assert(!result.success);
  assertStringIncludes(result.error.message, "mixes available and unavailable");
});

Deno.test("annual crime arrays must remain aligned", () => {
  const result = crimeSchema.safeParse({
    crimePerYear: { years: [2025], region: [], lad: [], lsoa: [] },
    crimeLsoa: {
      totalRate: 0,
      totalBucket: 0,
      rates: [],
      buckets: [],
      ratePositionsByBucket: [],
    },
    crimeLad: {
      totalRate: 0,
      totalBucket: 0,
      rates: [],
      buckets: [],
      ratePositionsByBucket: [],
    },
    updated: "2026-01-01",
  });
  assert(!result.success);
  assertStringIncludes(result.error.message, "misaligned year arrays");
});

Deno.test("nearby crime category and count arrays must align within each row", () => {
  const nearby = structuredClone(nearbyCrimeFixture);
  nearby.latitude.push(51.5);
  nearby.longitude.push(-0.1);
  nearby.location.push("Example Street");
  nearby.crimeType.push([1, 2]);
  nearby.crimeCount.push([3]);
  const result = nearbyCrimeSchema.safeParse(nearby);
  assert(!result.success);
  assertStringIncludes(result.error.message, "misaligned counts at row 0");
});

Deno.test("known fields are typed while newly added fields are preserved", () => {
  const environment = {
    ...sectionFixtures.environment,
    futureDataset: { value: 1 },
  };
  const parsed = sectionSchemas.environment.parse(environment);
  assertEquals(parsed.futureDataset, { value: 1 });
});
