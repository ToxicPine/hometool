import { test } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { assertEquals, assertRejects } from "../../../tests/assert.ts";
import { perimeterCreate } from "../commands/perimeter_create.ts";
import { perimeterDelete } from "../commands/perimeter_delete.ts";
import { perimeterUpdate } from "../commands/perimeter_update.ts";
import { RightmoveError } from "../lib/http.ts";
import { type FakeRightmove, fakeRightmove, runCommand } from "./helpers.ts";

const cambridge = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      id: "core",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [0.09, 52.22],
            [0.15, 52.22],
            [0.12, 52.18],
            [0.09, 52.22],
          ],
        ],
      },
    },
  ],
};

async function withRightmove(
  body: (rightmove: FakeRightmove, regionFile: string) => Promise<void>,
): Promise<void> {
  const rightmove = fakeRightmove();
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  const regionFile = `${dir}/areas.json`;
  await writeFile(regionFile, JSON.stringify(cambridge));
  try {
    await body(rightmove, regionFile);
  } finally {
    await rightmove.shutdown();
    await rm(dir, { recursive: true });
  }
}

test("perimeter-create reports the write in one shape", async () => {
  await withRightmove(async (rightmove, regionFile) => {
    const run = await runCommand(perimeterCreate, rightmove, {
      name: ["cambridge"],
      region: [regionFile],
    });
    assertEquals(run.code, 0);
    // nothing to warn about: the account came back showing the whole thing
    assertEquals(run.stderr, "");
    const { perimeter, ...record } = JSON.parse(run.stdout);
    assertEquals(record, {
      name: "cambridge",
      visibility: "visible",
      expectedPartIds: [10500001],
      partIds: [10500001],
      missingPartIds: [],
      strayPartIds: [],
      updatedAt: new Date(1788048200 * 1000).toISOString(),
    });
    assertEquals(perimeter.type, "Polygon");
  });
});

test("a name the account already uses is a usage error", async () => {
  await withRightmove(async (rightmove, regionFile) => {
    const options = { name: ["cambridge"], region: [regionFile] };
    await runCommand(perimeterCreate, rightmove, options);
    const error = await assertRejects(
      () => runCommand(perimeterCreate, rightmove, options),
      RightmoveError,
      'a saved perimeter named "cambridge" already exists',
    );
    assertEquals(error.exitCode, 2);
    assertEquals(rightmove.savedAreas.length, 1);
  });
});

test("perimeter-update reports a rename in the same shape", async () => {
  await withRightmove(async (rightmove, regionFile) => {
    await runCommand(perimeterCreate, rightmove, {
      name: ["cambridge"],
      region: [regionFile],
    });
    const run = await runCommand(
      perimeterUpdate,
      rightmove,
      { name: ["fens"] },
      ["cambridge"],
    );
    assertEquals(run.code, 0);
    assertEquals(run.stderr, "");
    const record = JSON.parse(run.stdout);
    assertEquals(record.name, "fens");
    assertEquals(record.visibility, "visible");
    assertEquals(record.expectedPartIds, [10500001]);
    assertEquals(record.partIds, [10500001]);
  });
});

test("perimeter-delete is silent after removing the perimeter", async () => {
  await withRightmove(async (rightmove, regionFile) => {
    await runCommand(perimeterCreate, rightmove, {
      name: ["cambridge"],
      region: [regionFile],
    });
    const run = await runCommand(perimeterDelete, rightmove, {}, ["cambridge"]);
    assertEquals(run, { code: 0, stdout: "", stderr: "" });
    assertEquals(rightmove.savedAreas, []);
  });
});
