import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import { RightmoveError } from "../lib/http.ts";
import {
  circlePolyline,
  parseLocationSpecifier,
  radiusAppliesTo,
  resolveLocationIdentifiers,
} from "../lib/location.ts";
import { decodePolyline } from "../lib/polyline.ts";
import { fixture, mockClient } from "./helpers.ts";

Deno.test("parseLocationSpecifier understands every documented form", () => {
  assertEquals(parseLocationSpecifier("region:274"), {
    kind: "typed",
    type: "REGION",
    id: "274",
  });
  assertEquals(parseLocationSpecifier("station:1703"), {
    kind: "typed",
    type: "STATION",
    id: "1703",
  });
  assertEquals(parseLocationSpecifier("saved-perimeter:10828774"), {
    kind: "saved-id",
    id: 10828774,
  });
  assertEquals(parseLocationSpecifier("saved-perimeter:lakes"), {
    kind: "saved-name",
    name: "lakes",
  });
  assertEquals(parseLocationSpecifier("point:0.1218,52.2053"), {
    kind: "point",
    longitude: 0.1218,
    latitude: 52.2053,
  });
  assertEquals(parseLocationSpecifier("REGION^274"), {
    kind: "identifier",
    identifier: "REGION^274",
  });
});

Deno.test("parseLocationSpecifier rejects malformed input", () => {
  assertThrows(() => parseLocationSpecifier("cambridge"), Error, "specifier");
  assertThrows(() => parseLocationSpecifier("point:52.2"), Error, "longitude");
  assertThrows(
    () => parseLocationSpecifier("point:200,52"),
    Error,
    "coordinate ranges",
  );
  assertThrows(() => parseLocationSpecifier("saved-perimeter:"), Error, "id");
  assertThrows(() => parseLocationSpecifier("region:abc"), Error, "form");
});

Deno.test("radius applies to typed locations but not perimeters", () => {
  assertEquals(radiusAppliesTo(parseLocationSpecifier("region:274")), true);
  assertEquals(radiusAppliesTo(parseLocationSpecifier("REGION^274")), true);
  assertEquals(
    radiusAppliesTo(parseLocationSpecifier("saved-perimeter:1")),
    false,
  );
  assertEquals(
    radiusAppliesTo(parseLocationSpecifier("point:0,52")),
    false,
  );
});

Deno.test("typed, raw and saved-id specifiers resolve without auth", async () => {
  const client = mockClient(() => new Response("{}"));
  assertEquals(
    await resolveLocationIdentifiers(
      parseLocationSpecifier("region:274"),
      client,
      undefined,
    ),
    ["REGION^274"],
  );
  assertEquals(
    await resolveLocationIdentifiers(
      parseLocationSpecifier("saved-perimeter:10828774"),
      client,
      undefined,
    ),
    ['USERDEFINEDAREA^{"id":10828774}'],
  );
});

Deno.test("saved-perimeter names resolve to one identifier per part", async () => {
  const client = mockClient(
    () => new Response(fixture("drawn_areas.json")),
    { cookie: "sso2=t" },
  );
  assertEquals(
    await resolveLocationIdentifiers(
      parseLocationSpecifier("saved-perimeter:lakes"),
      client,
      undefined,
    ),
    ['USERDEFINEDAREA^{"id":10500001}', 'USERDEFINEDAREA^{"id":10500002}'],
  );
});

Deno.test("saved-perimeter names need credentials (exit code 3)", async () => {
  const client = mockClient(() => new Response("{}"));
  const error = await assertRejects(
    () =>
      resolveLocationIdentifiers(
        parseLocationSpecifier("saved-perimeter:lakes"),
        client,
        undefined,
      ),
    RightmoveError,
    "requires RIGHTMOVE_SSO2",
  );
  assertEquals(error.exitCode, 3);
});

Deno.test("point resolves to a circle of the requested radius", async () => {
  const client = mockClient(() => new Response("{}"));
  const [identifier] = await resolveLocationIdentifiers(
    parseLocationSpecifier("point:0.1218,52.2053"),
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

Deno.test("circlePolyline produces a closed ring around the centre", () => {
  const ring = decodePolyline(circlePolyline(-0.1276, 51.5072, 1));
  const longitudes = ring.map(([, longitude]) => longitude);
  assertEquals(Math.min(...longitudes) < -0.1276, true);
  assertEquals(Math.max(...longitudes) > -0.1276, true);
});
