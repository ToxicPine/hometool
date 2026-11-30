import { test } from "bun:test";
import { assertEquals, assertRejects } from "../../../tests/assert.ts";
import { z } from "zod";
import { CliError } from "@hometool/cli/error";
import {
  regionOption,
  type RegionSelection,
  regionSelectionSchema,
  resolveRegionInputs,
} from "../mod.ts";
import {
  point,
  signal,
  square,
  withTempDir,
  writeCollection,
} from "./helpers.ts";

function selection(value: string): RegionSelection | string {
  const parsed = regionSelectionSchema.safeParse(value);
  return parsed.success ? parsed.data : parsed.error.issues[0].message;
}

function regionValues(
  values: unknown[] | undefined,
): RegionSelection[] | string {
  const parsed = regionOption("region").safeParse(values);
  return parsed.success ? parsed.data : parsed.error.issues[0].message;
}

test("a selection is a path, and everything after the last # is the id", () => {
  assertEquals(selection("a.json"), { path: "a.json", selectedId: undefined });
  assertEquals(selection("a#b#c"), { path: "a#b", selectedId: "c" });
});

test("a selection missing its path or its id is refused by name", () => {
  assertEquals(selection("#c"), "region path must not be empty");
  assertEquals(selection("a.json#"), "region id must not be empty");
});

// A bare --region used to leak "expected string, received boolean".
test("the region option rejects a bare flag and defaults to no regions", () => {
  assertEquals(regionValues([true]), "option --region requires a value");
  assertEquals(regionValues(undefined), []);
  assertEquals(regionValues(["a.json", "b.json#b"]), [
    { path: "a.json", selectedId: undefined },
    { path: "b.json", selectedId: "b" },
  ]);
});

test("the region option is what a command declares its option as", () => {
  const options = z.strictObject({ region: regionOption("region") });
  assertEquals(options.parse({ region: ["a.json#a"] }), {
    region: [{ path: "a.json", selectedId: "a" }],
  });
});

test("a file holding one region needs no id", () =>
  withTempDir(async (dir) => {
    const path = await writeCollection(dir, "a.json", [
      square("only", 0, 0, 1, { note: "kept" }),
      point("p1"),
    ]);

    const { regions, files } = await resolveRegionInputs(
      [{ path, selectedId: undefined }],
      signal,
    );

    assertEquals(
      regions.map(({ id }) => id),
      ["only"],
    );
    // foreign members ride along on a region, as they do on any feature
    assertEquals(regions[0].note, "kept");
    assertEquals(files.length, 1);
    assertEquals([...files[0].selectedIds], ["only"]);
  }));

test("a file holding several regions is read once for all its selections", () =>
  withTempDir(async (dir) => {
    const path = await writeCollection(dir, "a.json", [
      square("west"),
      square("east", 10),
    ]);

    const { regions, files } = await resolveRegionInputs(
      [
        { path, selectedId: "east" },
        { path, selectedId: "west" },
      ],
      signal,
    );

    assertEquals(
      regions.map(({ id }) => id),
      ["east", "west"],
    );
    assertEquals(files.length, 1);
    assertEquals([...files[0].selectedIds].sort(), ["east", "west"]);
  }));

// Two selections of one region are one input, however they were spelled.
test("selecting the same region twice is a usage error", () =>
  withTempDir(async (dir) => {
    const path = await writeCollection(dir, "a.json", [
      square("west"),
      square("east", 10),
    ]);

    const error = await assertRejects(
      () =>
        resolveRegionInputs(
          [
            { path, selectedId: "west" },
            { path, selectedId: "west" },
          ],
          signal,
        ),
      CliError,
      `region ${path}#west is selected more than once`,
    );
    assertEquals(error.exitCode, 2);
  }));

test("a file with no region features says so without listing none", () =>
  withTempDir(async (dir) => {
    const path = await writeCollection(dir, "a.json", [point("p1")]);

    const error = await assertRejects(
      () => resolveRegionInputs([{ path, selectedId: undefined }], signal),
      CliError,
      `${path} has no region features`,
    );
    assertEquals(error.message, `${path} has no region features`);
    assertEquals(error.exitCode, 2);
  }));

test("a file with several regions asks for one by id and lists them", () =>
  withTempDir(async (dir) => {
    const path = await writeCollection(dir, "a.json", [
      square("west"),
      square("east", 10),
    ]);

    await assertRejects(
      () => resolveRegionInputs([{ path, selectedId: undefined }], signal),
      CliError,
      `${path} has several region features; select one by id (candidates: "west", "east")`,
    );
  }));

test("an id that names nothing lists the candidates, or none of them", () =>
  withTempDir(async (dir) => {
    const regions = await writeCollection(dir, "a.json", [square("west")]);
    await assertRejects(
      () => resolveRegionInputs([{ path: regions, selectedId: "far" }], signal),
      CliError,
      `unknown region id "far" for ${regions} (candidates: "west")`,
    );

    const points = await writeCollection(dir, "b.json", [point("p1")]);
    await assertRejects(
      () => resolveRegionInputs([{ path: points, selectedId: "far" }], signal),
      CliError,
      `unknown region id "far" for ${points} (candidates: none)`,
    );
  }));

// "unknown region id" would send the user hunting for a typo that isn't
// there: the feature exists, it is just not a region.
test("an id that names a feature of another shape says what it is", () =>
  withTempDir(async (dir) => {
    const path = await writeCollection(dir, "a.json", [
      square("west"),
      point("p1"),
    ]);

    const error = await assertRejects(
      () => resolveRegionInputs([{ path, selectedId: "p1" }], signal),
      CliError,
      `feature "p1" in ${path} is a Point, not a region`,
    );
    assertEquals(error.exitCode, 2);
  }));

test("a region file that cannot be read names the path", () =>
  withTempDir(async (dir) => {
    await assertRejects(
      () =>
        resolveRegionInputs(
          [{ path: `${dir}/absent.json`, selectedId: undefined }],
          signal,
        ),
      CliError,
      `could not read ${dir}/absent.json`,
    );
  }));
