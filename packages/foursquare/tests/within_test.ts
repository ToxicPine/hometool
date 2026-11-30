import { test } from "bun:test";
import { readFile } from "node:fs/promises";
import {
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "../../../tests/assert.ts";
import type { Feature } from "geojson";
import { CliError, EXIT_USAGE } from "@hometool/cli/error";
import { within } from "../commands/within.ts";
import type { PlaceRecord } from "../lib/index_format.ts";
import { square, withTempDir, writeCollection, writeIndex } from "./helpers.ts";

const places: PlaceRecord[] = [
  {
    id: "a",
    name: "Cafe",
    latitude: 51.5,
    longitude: -0.1,
    categories: ["Dining and Drinking > Cafe"],
  },
  {
    id: "b",
    name: "Pub",
    latitude: 51.51,
    longitude: -0.11,
    categories: ["Dining and Drinking > Bar > Pub"],
  },
];

const london = square("region", -0.2, 51.4, 0.3);

// Runs the command the way the CLI runner would, against real temp files.
async function runWithin(
  options: Record<string, unknown[]>,
  outputFile: string,
): Promise<{
  notes: string;
  stdout: string;
  output: Record<string, unknown>;
}> {
  const notes: string[] = [];
  const output: string[] = [];
  const stdout = new WritableStream<Uint8Array>({
    write(chunk) {
      output.push(new TextDecoder().decode(chunk));
    },
  }).getWriter();
  const stderr = new WritableStream<Uint8Array>({
    write(chunk) {
      notes.push(new TextDecoder().decode(chunk));
    },
  }).getWriter();
  const code = await within.run({
    args: within.argsSchema.parse({ options, positionals: [outputFile] }),
    env: within.envSchema.parse({}),
    signal: new AbortController().signal,
    stdout,
    stderr,
  });
  assertEquals(code, 0);
  return {
    notes: notes.join(""),
    stdout: output.join(""),
    output: JSON.parse(await readFile(outputFile, "utf8")),
  };
}

function featureIds(collection: Record<string, unknown>): string[] {
  return (collection.features as Feature[])
    .map((feature) => String(feature.id))
    .sort();
}

test("a rerun refreshes the places it owns and leaves the rest alone", async () => {
  await withTempDir(async (dir) => {
    const indexPath = await writeIndex(dir, places);
    const regionFile = await writeCollection(
      dir,
      "region.json",
      [
        london,
        {
          type: "Feature",
          id: "home",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.1, 51.5] },
        },
      ],
      { name: "my regions" },
    );
    const outputFile = `${dir}/out.json`;

    const first = await runWithin(
      { region: [`${regionFile}#region`], index: [indexPath] },
      outputFile,
    );
    assertEquals(featureIds(first.output), [
      "fsq:a",
      "fsq:b",
      "home",
      "region",
    ]);
    assertEquals(first.stdout, "");
    assertEquals(first.output.sources, [{ name: "my regions" }]);

    // The output is the input second time round, which is the whole point of
    // keying the points: narrowing the filter must drop the pub.
    const second = await runWithin(
      {
        region: [`${outputFile}#region`],
        category: ["Cafe"],
        index: [indexPath],
      },
      outputFile,
    );
    assertEquals(featureIds(second.output), ["fsq:a", "home", "region"]);
    assertStringIncludes(
      second.notes,
      "1 point(s) from an earlier run no longer match",
    );
    // one entry per run's inputs, never a run's sources wrapped in the next
    assertEquals(second.output.sources, [{ name: "my regions" }]);
  });
});

test("a feature id used twice across the inputs is refused", async () => {
  await withTempDir(async (dir) => {
    const indexPath = await writeIndex(dir, places);
    const first = await writeCollection(dir, "one.json", [london]);
    const second = await writeCollection(dir, "two.json", [
      square("region", 0, 50, 1),
    ]);

    await assertRejects(
      () =>
        runWithin(
          {
            region: [`${first}#region`, `${second}#region`],
            index: [indexPath],
          },
          `${dir}/out.json`,
        ),
      CliError,
      'duplicate feature id "region" across input files',
    );
  });
});

test("a place cannot take over a feature that is not a point", async () => {
  await withTempDir(async (dir) => {
    const indexPath = await writeIndex(dir, places);
    const regionFile = await writeCollection(dir, "region.json", [
      london,
      square("fsq:a", 10, 10, 1),
    ]);

    await assertRejects(
      () =>
        runWithin(
          { region: [`${regionFile}#region`], index: [indexPath] },
          `${dir}/out.json`,
        ),
      CliError,
      'feature id "fsq:a" is already used by a Polygon feature',
    );
  });
});

test("a category the index has never heard of is a usage error", async () => {
  await withTempDir(async (dir) => {
    const indexPath = await writeIndex(dir, places);
    const regionFile = await writeCollection(dir, "region.json", [london]);

    const error = await assertRejects(
      () =>
        runWithin(
          {
            region: [`${regionFile}#region`],
            category: ["Laundromat"],
            index: [indexPath],
          },
          `${dir}/out.json`,
        ),
      CliError,
      "no category in the index matches Laundromat",
    );
    assertEquals(error.exitCode, EXIT_USAGE);
  });
});

test("a comma in a category name is not treated as a separator", () => {
  const category = "Cafe, Coffee, and Tea House";
  const args = within.argsSchema.parse({
    options: { region: ["region.geojson#area"], category: [category] },
    positionals: ["out.geojson"],
  });
  assertEquals(args.categories, [category]);
});
