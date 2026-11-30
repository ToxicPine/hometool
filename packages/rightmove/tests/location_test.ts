import { test } from "bun:test";
import { assertEquals } from "../../../tests/assert.ts";
import {
  circlePolyline,
  type LocationSpecifier,
  locationSpecifierSchema,
  radiusAppliesTo,
  resolveLocationIdentifiers,
} from "../lib/location.ts";
import { decodePolyline } from "../lib/polyline.ts";
import { fixture, mockClient } from "./helpers.ts";

function parseLocation(specifier: string): LocationSpecifier {
  return locationSpecifierSchema.parse(specifier);
}

function reason(specifier: string): string {
  const parsed = locationSpecifierSchema.safeParse(specifier);
  if (parsed.success) {
    throw new Error(`expected "${specifier}" to be rejected`);
  }
  return parsed.error.issues[0]?.message ?? "";
}

test("the location schema understands every documented form", () => {
  assertEquals(parseLocation("region:274"), {
    kind: "typed",
    type: "REGION",
    id: "274",
  });
  assertEquals(parseLocation("station:1703"), {
    kind: "typed",
    type: "STATION",
    id: "1703",
  });
  assertEquals(parseLocation("saved-perimeter:10828774"), {
    kind: "saved-id",
    id: 10828774,
  });
  assertEquals(parseLocation("saved-perimeter:lakes"), {
    kind: "saved-name",
    name: "lakes",
  });
  assertEquals(parseLocation("point:0.1218,52.2053"), {
    kind: "point",
    longitude: 0.1218,
    latitude: 52.2053,
  });
  assertEquals(parseLocation("REGION^274"), {
    kind: "identifier",
    identifier: "REGION^274",
  });
});

test("the location schema names what is wrong with a bad value", () => {
  assertEquals(
    reason("cambridge"),
    'location "cambridge" is not a <form>:<value> specifier or raw TYPE^ID identifier',
  );
  assertEquals(
    reason("point:52.2"),
    'point: requires <longitude>,<latitude>, got "52.2"',
  );
  assertEquals(
    reason("point:200,52"),
    "point:200,52 is outside valid coordinate ranges",
  );
  assertEquals(
    reason("saved-perimeter:"),
    "saved-perimeter: requires a name or id",
  );
  assertEquals(
    reason("region:abc").startsWith('unrecognised location form "region:"'),
    true,
  );
});

test("radius applies to typed locations but not perimeters", () => {
  assertEquals(radiusAppliesTo(parseLocation("region:274")), true);
  assertEquals(radiusAppliesTo(parseLocation("REGION^274")), true);
  assertEquals(radiusAppliesTo(parseLocation("saved-perimeter:1")), false);
  assertEquals(radiusAppliesTo(parseLocation("point:0,52")), false);
});

test("typed, raw and saved-id specifiers resolve without auth", async () => {
  const client = mockClient(() => new Response("{}"));
  assertEquals(
    await resolveLocationIdentifiers(
      parseLocation("region:274"),
      client,
      undefined,
    ),
    ["REGION^274"],
  );
  assertEquals(
    await resolveLocationIdentifiers(
      parseLocation("saved-perimeter:10828774"),
      client,
      undefined,
    ),
    ['USERDEFINEDAREA^{"id":10828774}'],
  );
});

test("saved-perimeter names resolve to one identifier per part", async () => {
  const client = mockClient(() => new Response(fixture("drawn_areas.json")), {
    cookie: "sso2=t",
  });
  assertEquals(
    await resolveLocationIdentifiers(
      parseLocation("saved-perimeter:lakes"),
      client,
      undefined,
    ),
    ['USERDEFINEDAREA^{"id":10500001}', 'USERDEFINEDAREA^{"id":10500002}'],
  );
});

test("point resolves to a circle of the requested radius", async () => {
  const client = mockClient(() => new Response("{}"));
  const [identifier] = await resolveLocationIdentifiers(
    parseLocation("point:0.1218,52.2053"),
    client,
    3,
  );
  const encoded = JSON.parse(identifier.replace("USERDEFINEDAREA^", ""));
  const ring = decodePolyline(encoded.polylines);
  assertEquals(ring.length, 33);
  assertEquals(ring[0], ring[ring.length - 1]);
  const latitudes = ring.map(([latitude]) => latitude);
  const maxLatitude = Math.max(...latitudes);
  const minLatitude = Math.min(...latitudes);
  // 3 miles ≈ 0.0435° of latitude either side of the centre
  assertEquals(Math.abs(maxLatitude - 52.2053 - 3 / 69) < 0.001, true);
  assertEquals(Math.abs(52.2053 - minLatitude - 3 / 69) < 0.001, true);
});

test("circlePolyline produces a closed ring around the centre", () => {
  const ring = decodePolyline(circlePolyline(-0.1276, 51.5072, 1));
  const longitudes = ring.map(([, longitude]) => longitude);
  assertEquals(Math.min(...longitudes) < -0.1276, true);
  assertEquals(Math.max(...longitudes) > -0.1276, true);
});
