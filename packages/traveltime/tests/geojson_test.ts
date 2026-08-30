import { assert, assertEquals } from "@std/assert";
import { withFeatureIds } from "../lib/geojson.ts";
import { booleanOption } from "../lib/options.ts";

const collection = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: { a: 1 }, geometry: null },
    { type: "Feature", properties: { b: 2 }, geometry: null },
  ],
};

Deno.test("every feature comes out with a unique id", () => {
  const result = withFeatureIds(collection) as {
    features: { id?: string; properties: unknown }[];
  };
  const ids = result.features.map((feature) => feature.id);
  assertEquals(ids.filter((id) => typeof id === "string").length, 2);
  assertEquals(new Set(ids).size, 2);
  // the payload is otherwise untouched
  assertEquals(result.features[0].properties, { a: 1 });
});

Deno.test("ids the API already supplied are kept", () => {
  const result = withFeatureIds({
    type: "FeatureCollection",
    features: [
      { type: "Feature", id: "given", properties: {}, geometry: null },
      { type: "Feature", properties: {}, geometry: null },
    ],
  }) as { features: { id?: string }[] };
  assertEquals(result.features[0].id, "given");
  assert(typeof result.features[1].id === "string");
  assert(result.features[1].id !== "given");
});

Deno.test("payloads that are not FeatureCollections pass straight through", () => {
  const shapes = { results: [{ shapes: [] }] };
  assertEquals(withFeatureIds(shapes), shapes);
  assertEquals(withFeatureIds(null), null);
  assertEquals(withFeatureIds("text"), "text");
  const malformed = { type: "FeatureCollection", features: "nope" };
  assertEquals(withFeatureIds(malformed), malformed);
});

Deno.test("a switch takes a bare flag or an explicit value", () => {
  const flag = booleanOption("--geojson");
  assertEquals(flag.parse([true]), true);
  assertEquals(flag.parse(["true"]), true);
  assertEquals(flag.parse(["false"]), false);
  assertEquals(flag.parse(undefined), false);
  const rejected = flag.safeParse(["yes"]);
  assertEquals(rejected.success, false);
  assertEquals(
    rejected.success ? "" : rejected.error.issues[0]?.message,
    "option --geojson must be true or false",
  );
});
