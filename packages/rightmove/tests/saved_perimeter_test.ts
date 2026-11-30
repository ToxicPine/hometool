import { test } from "bun:test";
import {
  assertEquals,
  assertRejects,
  assertThrows,
} from "../../../tests/assert.ts";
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

test("partName suffixes only multi-part perimeters", () => {
  assertEquals(partName("lakes", 0, 1), "lakes");
  assertEquals(partName("lakes", 0, 3), "lakes/1");
  assertEquals(partName("lakes", 2, 3), "lakes/3");
});

test("splitPartName inverts partName and leaves other names alone", () => {
  assertEquals(splitPartName("lakes"), { name: "lakes", part: null });
  assertEquals(splitPartName("lakes/2"), { name: "lakes", part: 2 });
  assertEquals(splitPartName("a/b"), { name: "a/b", part: null });
  assertEquals(splitPartName("Acceptable Currently"), {
    name: "Acceptable Currently",
    part: null,
  });
});

test("perimeterNameSchema rejects names that break addressing", () => {
  const schema = perimeterNameSchema("name");
  assertEquals(schema.safeParse("lakes").success, true);
  assertEquals(schema.safeParse("").success, false);
  assertEquals(schema.safeParse("lakes/1").success, false);
  assertEquals(schema.safeParse("10828774").success, false);
});

test("assembleSavedPerimeters reunites parts in order", async () => {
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

test("requireSavedPerimeter reports missing names with exit code 4", () => {
  const error = assertThrows(
    () => requireSavedPerimeter([], "nowhere"),
    RightmoveError,
    'no saved perimeter named "nowhere"',
  );
  assertEquals(error.exitCode, 4);
});

test("requireNameAvailable refuses a name the account already uses", () => {
  const perimeters = [
    {
      name: "lakes",
      partIds: [1],
      updatedAt: "2026-08-26T12:20:06.000Z",
      perimeter: { type: "Polygon", coordinates: [] },
    },
  ] as unknown as SavedPerimeter[];
  const error = assertThrows(
    () => requireNameAvailable(perimeters, "lakes"),
    RightmoveError,
    'a saved perimeter named "lakes" already exists',
  );
  assertEquals(error.exitCode, 2);
  requireNameAvailable(perimeters, "fens");
});

test("a read-back says which of the three things happened", async () => {
  const client = mockClient(() => new Response(fixture("drawn_areas.json")), {
    cookie,
  });
  const [lakes] = (await listSavedPerimeters(client)).filter(
    ({ name }) => name === "lakes",
  );

  const visible = describeReadBack("lakes", [10500001, 10500002], lakes);
  assertEquals(visible.visibility, "visible");
  assertEquals(visible.partIds, [10500001, 10500002]);
  assertEquals(visible.perimeter, lakes.perimeter);
  assertEquals(readBackNote(visible), undefined);

  // the write minted a third part and the account is showing two of them
  const partial = describeReadBack(
    "lakes",
    [10500001, 10500002, 10500003],
    lakes,
  );
  assertEquals(partial.visibility, "partial");
  assertEquals(partial.missingPartIds, [10500003]);
  assertEquals(
    readBackNote(partial)?.includes("showing 2 of the 3 written parts"),
    true,
  );

  const missing = describeReadBack("fens", [1], undefined);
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
// The audited regression: a count check called the stale listing "visible"
// while it still held only the replaced parts. Identity cannot be fooled —
// the right count of the wrong ids is "partial" (the new parts are missing)
// and old-plus-new is "stray-parts", never success.
test("a stale listing with the wrong part ids never reads as visible", async () => {
  const client = mockClient(() => new Response(fixture("drawn_areas.json")), {
    cookie,
  });
  const [lakes] = (await listSavedPerimeters(client)).filter(
    ({ name }) => name === "lakes",
  );
  // Replacement wrote parts [77, 78]; the listing still shows the old two.
  const stale = describeReadBack("lakes", [77, 78], lakes);
  assertEquals(stale.visibility, "partial");
  assertEquals(stale.missingPartIds, [77, 78]);
  assertEquals(stale.strayPartIds, [10500001, 10500002]);
  assertEquals(
    readBackNote(stale)?.includes(
      "2 part(s) this write did not create (ids 10500001, 10500002)",
    ),
    true,
  );
  // The union of old and new: everything written is there, but so is what
  // the delete has not yet flushed from the listing.
  const union = describeReadBack("lakes", [10500001], lakes);
  assertEquals(union.visibility, "stray-parts");
  assertEquals(union.missingPartIds, []);
  assertEquals(union.strayPartIds, [10500002]);
  assertEquals(readBackNote(union)?.includes("ids 10500002"), true);
});

test("readBackSavedPerimeter returns at once when parts are all visible", async () => {
  let calls = 0;
  const client = mockClient(
    () => {
      calls++;
      return new Response(fixture("drawn_areas.json"));
    },
    { cookie },
  );
  const readBack = await readBackSavedPerimeter(
    client,
    "lakes",
    [10500001, 10500002],
  );
  assertEquals(readBack.visibility, "visible");
  assertEquals(readBack.partIds, [10500001, 10500002]);
  assertEquals(calls, 1);
});

test("readBackSavedPerimeter outwaits a lagging listing", async () => {
  // The listing serves the pre-write view twice before catching up; the
  // loop must keep asking until the exact written ids appear.
  let calls = 0;
  const fresh = fixture("drawn_areas.json");
  const listing = JSON.parse(fresh);
  const stale = JSON.stringify({
    response: {
      drawnAreas: listing.response.drawnAreas.filter(
        (area: { name: string }) => !area.name.startsWith("lakes"),
      ),
    },
  });
  const client = mockClient(
    () => {
      calls++;
      return new Response(calls < 3 ? stale : fresh);
    },
    { cookie },
  );
  const readBack = await readBackSavedPerimeter(
    client,
    "lakes",
    [10500001, 10500002],
    { minTimeout: 1 },
  );
  assertEquals(readBack.visibility, "visible");
  assertEquals(calls, 3);
});

test("readBackSavedPerimeter does not retry a rejected session", async () => {
  let calls = 0;
  const client = mockClient(
    () => {
      calls++;
      return new Response("", { status: 401 });
    },
    { cookie },
  );
  const error = await assertRejects(
    () => readBackSavedPerimeter(client, "lakes", [10500001, 10500002]),
    RightmoveError,
    "invalid or has expired",
  );
  assertEquals(error.exitCode, 3);
  assertEquals(calls, 1);
});

test("createSavedPerimeter names one part per polygon", async () => {
  const created: { name: string; polygons: string[] }[] = [];
  let nextId = 1;
  const client = mockClient(
    (_url, init) => {
      created.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ drawnAreaId: nextId++ }), {
        status: 201,
      });
    },
    { cookie },
  );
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
