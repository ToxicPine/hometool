import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import { RightmoveError } from "../lib/http.ts";
import {
  createSavedPerimeter,
  describeReadBack,
  listSavedPerimeters,
  partName,
  perimeterNameSchema,
  readBackNote,
  readBackSavedPerimeter,
  requireNameAvailable,
  requireSavedPerimeter,
  type SavedPerimeter,
  splitPartName,
} from "../lib/saved_perimeter.ts";
import { fixture, mockClient } from "./helpers.ts";

const cookie = "sso2=test-token";

Deno.test("partName suffixes only multi-part perimeters", () => {
  assertEquals(partName("lakes", 0, 1), "lakes");
  assertEquals(partName("lakes", 0, 3), "lakes/1");
  assertEquals(partName("lakes", 2, 3), "lakes/3");
});

Deno.test("splitPartName inverts partName and leaves other names alone", () => {
  assertEquals(splitPartName("lakes"), { name: "lakes", part: null });
  assertEquals(splitPartName("lakes/2"), { name: "lakes", part: 2 });
  assertEquals(splitPartName("a/b"), { name: "a/b", part: null });
  assertEquals(splitPartName("Acceptable Currently"), {
    name: "Acceptable Currently",
    part: null,
  });
});

Deno.test("perimeterNameSchema rejects names that break addressing", () => {
  const schema = perimeterNameSchema("name");
  assertEquals(schema.safeParse("lakes").success, true);
  assertEquals(schema.safeParse("").success, false);
  assertEquals(schema.safeParse("lakes/1").success, false);
  assertEquals(schema.safeParse("10828774").success, false);
});

Deno.test("assembleSavedPerimeters reunites parts in order", async () => {
  const client = mockClient(() => new Response(fixture("drawn_areas.json")), {
    cookie,
  });
  const perimeters = await listSavedPerimeters(client);
  assertEquals(perimeters.length, 2);
  const single = requireSavedPerimeter(perimeters, "hometool-test-area");
  assertEquals(single.partIds, [10411272]);
  assertEquals(single.perimeter.type, "Polygon");
  const lakes = requireSavedPerimeter(perimeters, "lakes");
  assertEquals(lakes.partIds, [10500001, 10500002]);
  assertEquals(lakes.perimeter.type, "MultiPolygon");
  assertEquals(lakes.updatedAt, new Date(1788048300 * 1000).toISOString());
});

Deno.test("requireSavedPerimeter reports missing names with exit code 4", () => {
  const error = assertThrows(
    () => requireSavedPerimeter([], "nowhere"),
    RightmoveError,
    'no saved perimeter named "nowhere"',
  );
  assertEquals(error.exitCode, 4);
});

Deno.test("requireNameAvailable refuses a name the account already uses", () => {
  const perimeters = [{
    name: "lakes",
    partIds: [1],
    updatedAt: "2026-08-26T12:20:06.000Z",
    perimeter: { type: "Polygon", coordinates: [] },
  }] as unknown as SavedPerimeter[];
  const error = assertThrows(
    () => requireNameAvailable(perimeters, "lakes"),
    RightmoveError,
    'a saved perimeter named "lakes" already exists',
  );
  assertEquals(error.exitCode, 2);
  requireNameAvailable(perimeters, "fens");
});

Deno.test("a read-back says which of the three things happened", async () => {
  const client = mockClient(() => new Response(fixture("drawn_areas.json")), {
    cookie,
  });
  const [lakes] = (await listSavedPerimeters(client)).filter(
    ({ name }) => name === "lakes",
  );

  const visible = describeReadBack("lakes", 2, lakes);
  assertEquals(visible.visibility, "visible");
  assertEquals(visible.partIds, [10500001, 10500002]);
  assertEquals(visible.perimeter, lakes.perimeter);
  assertEquals(readBackNote(visible), undefined);

  // the write asked for three parts and the account is showing two
  const partial = describeReadBack("lakes", 3, lakes);
  assertEquals(partial.visibility, "partial");
  assertEquals(partial.partIds, [10500001, 10500002]);
  assertEquals(readBackNote(partial)?.includes("showing 2 of 3 parts"), true);

  const missing = describeReadBack("fens", 1, undefined);
  assertEquals(missing.visibility, "not-yet-visible");
  assertEquals(missing.partIds, []);
  assertEquals(missing.updatedAt, null);
  assertEquals(missing.perimeter, null);
  assertEquals(
    readBackNote(missing)?.includes("not in the saved-areas listing yet"),
    true,
  );
});

// The exhausted-retry path is deliberately untested here: it backs off for
// 22.5s. What it reports is describeReadBack's business, tested above.
Deno.test("readBackSavedPerimeter returns at once when parts are all visible", async () => {
  let calls = 0;
  const client = mockClient(() => {
    calls++;
    return new Response(fixture("drawn_areas.json"));
  }, { cookie });
  const readBack = await readBackSavedPerimeter(client, "lakes", 2);
  assertEquals(readBack.visibility, "visible");
  assertEquals(readBack.partIds, [10500001, 10500002]);
  assertEquals(calls, 1);
});

Deno.test("readBackSavedPerimeter does not retry a rejected session", async () => {
  let calls = 0;
  const client = mockClient(() => {
    calls++;
    return new Response("", { status: 401 });
  }, { cookie });
  const error = await assertRejects(
    () => readBackSavedPerimeter(client, "lakes", 2),
    RightmoveError,
    "invalid or has expired",
  );
  assertEquals(error.exitCode, 3);
  assertEquals(calls, 1);
});

Deno.test("createSavedPerimeter names one part per polygon", async () => {
  const created: { name: string; polygons: string[] }[] = [];
  let nextId = 1;
  const client = mockClient((_url, init) => {
    created.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ drawnAreaId: nextId++ }), {
      status: 201,
    });
  }, { cookie });
  const partIds = await createSavedPerimeter(client, "lakes", ["aa", "bb"]);
  assertEquals(partIds, [1, 2]);
  assertEquals(created, [
    { polygons: ["aa"], name: "lakes/1" },
    { polygons: ["bb"], name: "lakes/2" },
  ]);
  const singleIds = await createSavedPerimeter(client, "solo", ["cc"]);
  assertEquals(singleIds, [3]);
  assertEquals(created[2], { polygons: ["cc"], name: "solo" });
});
