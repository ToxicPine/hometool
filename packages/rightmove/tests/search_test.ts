import { test } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { assertEquals } from "../../../tests/assert.ts";
import { search } from "../commands/search.ts";
import { fakeRightmove, runCommand } from "./helpers.ts";

test("search post-filters a filled hole to the original region", async () => {
  const rightmove = fakeRightmove();
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const areas = `${dir}/areas.json`;
    await writeFile(
      areas,
      JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            id: "with-hole",
            properties: {},
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [0.09, 52.18],
                  [0.15, 52.18],
                  [0.15, 52.23],
                  [0.09, 52.23],
                  [0.09, 52.18],
                ],
                [
                  [0.1, 52.19],
                  [0.12, 52.19],
                  [0.12, 52.2],
                  [0.1, 52.2],
                  [0.1, 52.19],
                ],
              ],
            },
          },
        ],
      }),
    );

    const run = await runCommand(search, rightmove, { region: [areas] });
    const output = JSON.parse(run.stdout);

    assertEquals(run.code, 0);
    assertEquals(output.resultCount, 2);
    assertEquals(
      output.properties.map(({ id }: { id: number }) => id),
      [87623418],
    );
  } finally {
    await rightmove.shutdown();
    await rm(dir, { recursive: true });
  }
});

test("search filters a collapsed polygon’s enclosing rectangle against the original boundary", async () => {
  const rightmove = fakeRightmove();
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const areas = `${dir}/tiny.json`;
    await writeFile(
      areas,
      JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            id: "tiny",
            properties: {},
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [0.1111059, 52.1950349],
                  [0.1111061, 52.1950349],
                  [0.1111061, 52.1950351],
                  [0.1111059, 52.1950351],
                  [0.1111059, 52.1950349],
                ],
              ],
            },
          },
        ],
      }),
    );
    const run = await runCommand(search, rightmove, { region: [areas] });
    const output = JSON.parse(run.stdout);
    assertEquals(run.code, 0);
    assertEquals(output.resultCount, 2);
    assertEquals(
      output.properties.map(({ id }: { id: number }) => id),
      [92408700],
    );
  } finally {
    await rightmove.shutdown();
    await rm(dir, { recursive: true });
  }
});
