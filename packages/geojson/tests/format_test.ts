import { test } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import {
  assertEquals,
  assertRejects,
  assertStringIncludes,
  assertThrows,
} from "../../../tests/assert.ts";
import { CliError } from "@hometool/cli/error";
import {
  collectSourceMetadata,
  type InputFeatureCollection,
  parseUnkeyedFeatureCollection,
  readFeatureCollection,
  requireUniqueFeatureIds,
  writeFeatureCollection,
} from "../mod.ts";
import {
  point,
  signal,
  square,
  withTempDir,
  writeCollection,
} from "./helpers.ts";

function collection(
  features: unknown[],
  metadata: Record<string, unknown> = {},
): InputFeatureCollection {
  return {
    ...metadata,
    type: "FeatureCollection",
    features,
  } as InputFeatureCollection;
}

test("reading a file keeps its foreign members and feature ids", () =>
  withTempDir(async (dir) => {
    const path = await writeCollection(
      dir,
      "a.json",
      [{ ...point("p1"), note: "kept" }],
      { name: "first" },
    );

    const parsed = await readFeatureCollection(path, signal);

    assertEquals(parsed.name, "first");
    assertEquals(
      parsed.features.map(({ id }) => id),
      ["p1"],
    );
    assertEquals(parsed.features[0].note, "kept");
  }));

test("a feature without a usable id names the invariant it broke", () =>
  withTempDir(async (dir) => {
    const path = await writeCollection(dir, "a.json", [point(undefined)]);

    const error = await assertRejects(
      () => readFeatureCollection(path, signal),
      CliError,
      "feature must carry a string or number id",
    );
    assertStringIncludes(error.message, "features.0.id");
  }));

// A missing id used to hide the coordinate error that is actually worth
// fixing, because only the first issue was rendered.
test("every problem in a document is reported, not just the first", () =>
  withTempDir(async (dir) => {
    const path = await writeCollection(dir, "a.json", [
      point(undefined),
      point("p2", ["nope", 0] as unknown as number[]),
    ]);

    const error = await assertRejects(
      () => readFeatureCollection(path, signal),
      CliError,
    );
    assertStringIncludes(error.message, `invalid GeoJSON in ${path}:\n`);
    assertStringIncludes(
      error.message,
      "feature must carry a string or number id",
    );
    assertStringIncludes(error.message, "features.1.geometry.coordinates.0");
  }));

// Ids are compared as strings throughout, so a file cannot hold both.
test('the number 1 and the string "1" are one id, and clash', () =>
  withTempDir(async (dir) => {
    const path = await writeCollection(dir, "a.json", [
      point(1),
      point("1", [1, 1]),
    ]);

    await assertRejects(
      () => readFeatureCollection(path, signal),
      CliError,
      'features.1.id: duplicate feature id "1"',
    );
  }));

test("a missing file and malformed JSON each name the path", () =>
  withTempDir(async (dir) => {
    await assertRejects(
      () => readFeatureCollection(`${dir}/absent.json`, signal),
      CliError,
      `could not read ${dir}/absent.json`,
    );

    const broken = `${dir}/broken.json`;
    await writeFile(broken, "{");
    await assertRejects(
      () => readFeatureCollection(broken, signal),
      CliError,
      `invalid GeoJSON in ${broken}`,
    );
  }));

// The two entry points look interchangeable and are not: only the strict
// one guarantees the ids the rest of the workspace keys features by.
test("the unkeyed parse accepts features the strict read refuses", () =>
  withTempDir(async (dir) => {
    const document = {
      type: "FeatureCollection",
      source: "TravelTime",
      features: [point(undefined), point(undefined)],
    };

    const parsed = parseUnkeyedFeatureCollection(document, "an API response");
    assertEquals(parsed.features.length, 2);
    assertEquals(parsed.source, "TravelTime");

    const path = await writeCollection(dir, "a.json", document.features);
    await assertRejects(() => readFeatureCollection(path, signal), CliError);
  }));

test("ids clashing across input files are refused up front", () => {
  requireUniqueFeatureIds([
    collection([point("p1")]),
    collection([point("p2")]),
  ]);

  assertThrows(
    () =>
      requireUniqueFeatureIds([
        collection([point("p1")]),
        collection([point("p1")]),
      ]),
    CliError,
    'duplicate feature id "p1" across input files',
  );
});

test("source metadata collects foreign members and stays flat", () => {
  assertEquals(
    collectSourceMetadata([
      collection([], { name: "first" }),
      collection([]),
      collection([], { sources: [{ name: "older" }], name: "third" }),
    ]),
    [{ name: "first" }, { name: "older" }, { name: "third" }],
  );
});

// The lifting is for this format's own `sources` array. Anything else under
// that name is somebody's data, and deleting it would be a lie.
test("a sources member that is not an array survives as a foreign member", () => {
  assertEquals(
    collectSourceMetadata([collection([], { sources: "somewhere", n: 1 })]),
    [{ sources: "somewhere", n: 1 }],
  );
});

test("writing a collection round-trips its features and sources", () =>
  withTempDir(async (dir) => {
    const path = `${dir}/out.json`;
    await writeFeatureCollection(
      path,
      [{ name: "first" }],
      [point("p1"), square("r1")],
      signal,
    );

    const written = await readFeatureCollection(path, signal);
    assertEquals(written.sources, [{ name: "first" }]);
    assertEquals(
      written.features.map(({ id }) => id),
      ["p1", "r1"],
    );

    await writeFeatureCollection(path, [], [point("p1")], signal);
    const again = JSON.parse(await readFile(path, "utf8"));
    assertEquals("sources" in again, false);
  }));

// Commands rewrite their own input, so a failed write must leave the file
// they were reading from — and the directory around it — as it found them.
test("a failed write leaves the target and no debris behind", () =>
  withTempDir(async (dir) => {
    const target = `${dir}/target`;
    await mkdir(target);

    await assertRejects(
      () => writeFeatureCollection(target, [], [point("p1")], signal),
      CliError,
      `could not write ${target}`,
    );

    assertEquals(
      [...readdirSync(dir, { withFileTypes: true })].map(({ name }) => name),
      ["target"],
    );
  }));
