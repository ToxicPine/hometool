import { assert, assertEquals, assertRejects } from "@std/assert";
import type { CommandDescriptor } from "@hometool/cli/command";
import { CliError } from "@hometool/cli/error";
import { mergeCommand } from "../commands/merge.ts";
import {
  intersectionCommand,
  unionCommand,
} from "../commands/region_operation.ts";
import { withinCommand } from "../commands/within.ts";

function square(
  id: string,
  west: number,
  south: number,
  size: number,
  extra: Record<string, unknown> = {},
) {
  return {
    type: "Feature",
    id,
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [[
        [west, south],
        [west + size, south],
        [west + size, south + size],
        [west, south + size],
        [west, south],
      ]],
    },
    ...extra,
  };
}

function point(id: string, coordinates: number[]) {
  return {
    type: "Feature",
    id,
    properties: {},
    geometry: { type: "Point", coordinates },
  };
}

async function writeCollection(
  dir: string,
  name: string,
  features: unknown[],
  metadata: Record<string, unknown> = {},
): Promise<string> {
  const path = `${dir}/${name}`;
  await Deno.writeTextFile(
    path,
    JSON.stringify({ ...metadata, type: "FeatureCollection", features }),
  );
  return path;
}

// Runs a command the way the CLI runner would, against real temp files.
async function runOp(
  command: CommandDescriptor,
  options: Record<string, unknown[]>,
  outputFile: string,
): Promise<Record<string, unknown>> {
  const sink = new WritableStream<Uint8Array>({ write() {} });
  const stdout = sink.getWriter();
  const code = await command.run({
    args: command.argsSchema.parse({ options, positionals: [outputFile] }),
    env: command.envSchema.parse({}),
    signal: new AbortController().signal,
    stdin: new ReadableStream<Uint8Array<ArrayBuffer>>(),
    stdout,
    stderr: stdout,
  });
  assertEquals(code, 0);
  return JSON.parse(await Deno.readTextFile(outputFile));
}

Deno.test("merge combines features and refuses clashes", async (t) => {
  const dir = await Deno.makeTempDir();
  try {
    const a = await writeCollection(dir, "a.json", [point("p1", [0, 0])], {
      name: "first",
    });
    const b = await writeCollection(dir, "b.json", [point("p2", [1, 1])]);
    const out = `${dir}/out.json`;

    await t.step("features from every input survive", async () => {
      const output = await runOp(mergeCommand, { input: [a, b] }, out);
      assertEquals(
        (output.features as { id: string }[]).map(({ id }) => id),
        ["p1", "p2"],
      );
      assertEquals(output.sources, [{ name: "first" }]);
    });

    await t.step("the same file twice is refused, not deduped", async () => {
      await assertRejects(
        () => runOp(mergeCommand, { input: [a, a] }, out),
        CliError,
        "given more than once",
      );
    });

    await t.step("a duplicate feature id across files is refused", async () => {
      const c = await writeCollection(dir, "c.json", [point("p1", [2, 2])]);
      await assertRejects(
        () => runOp(mergeCommand, { input: [a, c] }, out),
        CliError,
        'duplicate feature id "p1"',
      );
    });

    await t.step("re-merging an output keeps sources flat", async () => {
      const merged = await runOp(mergeCommand, { input: [a, b] }, out);
      assertEquals(merged.sources, [{ name: "first" }]);
      const d = await writeCollection(dir, "d.json", [point("p3", [3, 3])], {
        name: "third",
      });
      const again = await runOp(mergeCommand, { input: [out, d] }, out);
      assertEquals(again.sources, [{ name: "first" }, { name: "third" }]);
    });
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("intersection replaces regions and refuses a null result", async (t) => {
  const dir = await Deno.makeTempDir();
  try {
    const out = `${dir}/out.json`;
    const a = await writeCollection(dir, "a.json", [
      square("a", 0, 0, 2),
      point("keep-me", [9, 9]),
    ]);
    const b = await writeCollection(dir, "b.json", [square("b", 1, 1, 2)]);

    await t.step("overlapping squares yield their shared area", async () => {
      const output = await runOp(
        intersectionCommand,
        { input: [`${a}#a`, b] },
        out,
      );
      const features = output.features as {
        id: string;
        geometry: { type: string; coordinates: number[][][][] };
      }[];
      assertEquals(features.length, 2);
      assertEquals(features[0].id, "keep-me");
      const result = features[1];
      assertEquals(result.geometry.type, "MultiPolygon");
      const ring = result.geometry.coordinates[0][0];
      const xs = ring.map(([x]) => x);
      const ys = ring.map(([, y]) => y);
      assertEquals([Math.min(...xs), Math.max(...xs)], [1, 2]);
      assertEquals([Math.min(...ys), Math.max(...ys)], [1, 2]);
    });

    await t.step(
      "disjoint squares are an error, not an empty shape",
      async () => {
        const far = await writeCollection(dir, "far.json", [
          square("far", 10, 10, 1),
        ]);
        await assertRejects(
          () => runOp(intersectionCommand, { input: [`${a}#a`, far] }, out),
          CliError,
          "do not intersect",
        );
      },
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("union combines the selected regions", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const out = `${dir}/out.json`;
    const a = await writeCollection(dir, "a.json", [square("a", 0, 0, 2)]);
    const b = await writeCollection(dir, "b.json", [square("b", 1, 0, 2)]);
    const output = await runOp(unionCommand, { input: [a, b] }, out);
    const features = output.features as {
      geometry: { type: string; coordinates: number[][][][] };
    }[];
    assertEquals(features.length, 1);
    const xs = features[0].geometry.coordinates[0][0].map(([x]) => x);
    assertEquals([Math.min(...xs), Math.max(...xs)], [0, 3]);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("within keeps inside points and applies MultiPoint all-or-nothing", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const out = `${dir}/out.json`;
    const region = await writeCollection(dir, "region.json", [
      square("r", 0, 0, 10),
    ]);
    const subject = await writeCollection(dir, "points.json", [
      point("inside", [5, 5]),
      point("boundary", [0, 5]),
      point("outside", [15, 5]),
      {
        type: "Feature",
        id: "straddling",
        properties: {},
        geometry: { type: "MultiPoint", coordinates: [[5, 5], [15, 5]] },
      },
      {
        type: "Feature",
        id: "empty",
        properties: {},
        geometry: { type: "MultiPoint", coordinates: [] },
      },
      square("not-a-point", 1, 1, 1),
    ]);
    const output = await runOp(
      withinCommand,
      { input: [subject], region: [region] },
      out,
    );
    assertEquals(
      (output.features as { id: string }[]).map(({ id }) => id),
      ["inside", "boundary"],
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("within combines several regions before filtering", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const out = `${dir}/out.json`;
    const regions = await writeCollection(dir, "regions.json", [
      square("west", 0, 0, 2),
      square("east", 10, 0, 2),
    ]);
    const subject = await writeCollection(dir, "points.json", [
      point("in-west", [1, 1]),
      point("in-east", [11, 1]),
      point("between", [5, 1]),
    ]);
    const output = await runOp(
      withinCommand,
      { input: [subject], region: [`${regions}#west`, `${regions}#east`] },
      out,
    );
    assertEquals(
      (output.features as { id: string }[]).map(({ id }) => id),
      ["in-west", "in-east"],
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("region selection errors are usage errors", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const regions = await writeCollection(dir, "regions.json", [
      square("a", 0, 0, 1),
      square("b", 2, 0, 1),
    ]);
    const error = await assertRejects(
      () =>
        runOp(
          withinCommand,
          { input: [regions], region: [regions] },
          `${dir}/out.json`,
        ),
      CliError,
      "several region features",
    );
    assert(error instanceof CliError);
    assertEquals(error.exitCode, 2);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
