import { assert, assertEquals, assertMatch, assertRejects } from "@std/assert";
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

const decoder = new TextDecoder();

function captureWriter(
  chunks: string[],
): WritableStreamDefaultWriter<Uint8Array> {
  return new WritableStream<Uint8Array>({
    write(chunk) {
      chunks.push(decoder.decode(chunk));
    },
  }).getWriter();
}

interface OpResult {
  /** The collection written to the output file. */
  output: Record<string, unknown>;
  /** The summary written to stdout. */
  summary: Record<string, unknown>;
}

// Runs a command the way the CLI runner would, against real temp files. The
// two streams are kept apart: a summary written to the wrong one is a bug
// the harness has to be able to see.
async function runOp(
  command: CommandDescriptor,
  options: Record<string, unknown[]>,
  outputFile: string,
): Promise<OpResult> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await command.run({
    args: command.argsSchema.parse({ options, positionals: [outputFile] }),
    env: command.envSchema.parse({}),
    signal: new AbortController().signal,
    stdout: captureWriter(out),
    stderr: captureWriter(err),
  });
  assertEquals(code, 0);
  assertEquals(err.join(""), "", "a successful command says nothing on stderr");
  return {
    output: JSON.parse(await Deno.readTextFile(outputFile)),
    summary: JSON.parse(out.join("")),
  };
}

function featureIds(output: Record<string, unknown>): string[] {
  return (output.features as { id: string }[]).map(({ id }) => id);
}

function newFeature(output: Record<string, unknown>) {
  const features = output.features as {
    id: string;
    properties: { sources: unknown[] };
    geometry: { type: string; coordinates: number[][][][] };
  }[];
  return features[features.length - 1];
}

function argsIssues(
  command: CommandDescriptor,
  options: Record<string, (string | true)[]>,
): string[] {
  const result = command.argsSchema.safeParse({
    options,
    positionals: ["out.json"],
  });
  assert(!result.success, "expected these arguments to be refused");
  return result.error.issues.map((issue) => issue.message);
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
      const { output } = await runOp(mergeCommand, { input: [a, b] }, out);
      assertEquals(featureIds(output), ["p1", "p2"]);
      assertEquals(output.sources, [{ name: "first" }]);
    });

    await t.step("stdout says what was read and written", async () => {
      const { summary } = await runOp(mergeCommand, { input: [a, b] }, out);
      assertEquals(summary, { inputs: 2, features: 2, outputFile: out });
    });

    await t.step("one input is a normalising pass, not an error", async () => {
      const { output, summary } = await runOp(
        mergeCommand,
        { input: [a] },
        out,
      );
      assertEquals(featureIds(output), ["p1"]);
      assertEquals(summary.inputs, 1);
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
      assertEquals(merged.output.sources, [{ name: "first" }]);
      const d = await writeCollection(dir, "d.json", [point("p3", [3, 3])], {
        name: "third",
      });
      const again = await runOp(mergeCommand, { input: [out, d] }, out);
      assertEquals(again.output.sources, [
        { name: "first" },
        { name: "third" },
      ]);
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
      const { output } = await runOp(
        intersectionCommand,
        { input: [`${a}#a`, b] },
        out,
      );
      assertEquals(featureIds(output), ["keep-me", "intersection:a+b"]);
      const result = newFeature(output);
      assertEquals(result.geometry.type, "MultiPolygon");
      const ring = result.geometry.coordinates[0][0];
      const xs = ring.map(([x]) => x);
      const ys = ring.map(([, y]) => y);
      assertEquals([Math.min(...xs), Math.max(...xs)], [1, 2]);
      assertEquals([Math.min(...ys), Math.max(...ys)], [1, 2]);
    });

    await t.step("stdout says what it consumed and produced", async () => {
      const { summary } = await runOp(
        intersectionCommand,
        { input: [`${a}#a`, b] },
        out,
      );
      assertEquals(summary, {
        consumedRegions: ["a", "b"],
        featureId: "intersection:a+b",
        preservedFeatures: 1,
        outputFile: out,
      });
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
    const { output } = await runOp(unionCommand, { input: [a, b] }, out);
    assertEquals(featureIds(output), ["union:a+b"]);
    const xs = newFeature(output).geometry.coordinates[0][0].map(([x]) => x);
    assertEquals([Math.min(...xs), Math.max(...xs)], [0, 3]);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("the new feature's id is derived from what produced it", async (t) => {
  const dir = await Deno.makeTempDir();
  try {
    const a = await writeCollection(dir, "a.json", [square("a", 0, 0, 2)]);
    const b = await writeCollection(dir, "b.json", [square("b", 1, 0, 2)]);
    const c = await writeCollection(dir, "c.json", [square("c", 1, 0, 2)]);

    const out = `${dir}/out.json`;
    const other = `${dir}/other.json`;

    await t.step("a re-run writes the same file, byte for byte", async () => {
      await runOp(unionCommand, { input: [a, b] }, out);
      await runOp(unionCommand, { input: [a, b] }, other);
      assertEquals(
        await Deno.readTextFile(out),
        await Deno.readTextFile(other),
      );
    });

    await t.step(
      "the order the regions came in is not part of it",
      async () => {
        const first = await runOp(unionCommand, { input: [a, b] }, out);
        const again = await runOp(unionCommand, { input: [b, a] }, other);
        assertEquals(first.summary.featureId, "union:a+b");
        assertEquals(again.summary.featureId, "union:a+b");
      },
    );

    await t.step("other regions give another id", async () => {
      const { summary } = await runOp(unionCommand, { input: [a, c] }, out);
      assertEquals(summary.featureId, "union:a+c");
    });

    await t.step("the operation is part of it", async () => {
      const { summary } = await runOp(
        intersectionCommand,
        { input: [a, b] },
        out,
      );
      assertEquals(summary.featureId, "intersection:a+b");
    });

    await t.step('an id containing "+" cannot forge another pair', async () => {
      // Without percent-encoding, consuming the single region "a+b" would
      // derive the same id as consuming the pair a, b.
      const forged = await writeCollection(dir, "forged.json", [
        square("a+b", 0, 0, 2),
        square("c", 1, 0, 2),
      ]);
      const { summary } = await runOp(
        unionCommand,
        { input: [`${forged}#a+b`, `${forged}#c`] },
        out,
      );
      assertEquals(summary.featureId, "union:a%2Bb+c");
    });

    await t.step("unwieldy id lists collapse to a stable hash", async () => {
      const west = "w".repeat(40);
      const east = "e".repeat(40);
      const long = await writeCollection(dir, "long.json", [
        square(west, 0, 0, 2),
        square(east, 1, 0, 2),
      ]);
      const inputs = { input: [`${long}#${west}`, `${long}#${east}`] };
      const first = await runOp(unionCommand, inputs, out);
      const again = await runOp(unionCommand, inputs, other);
      assertMatch(String(first.summary.featureId), /^union:[0-9a-f]{12}$/);
      assertEquals(again.summary.featureId, first.summary.featureId);
    });

    await t.step("an id another feature already holds is refused", async () => {
      const taken = await writeCollection(dir, "taken.json", [
        square("a", 0, 0, 2),
        square("b", 1, 0, 2),
        point("union:a+b", [9, 9]),
      ]);
      await assertRejects(
        () => runOp(unionCommand, { input: [`${taken}#a`, `${taken}#b`] }, out),
        CliError,
        'feature "union:a+b" already exists',
      );
    });
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("chaining operations keeps the consumed regions flat", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const first = `${dir}/first.json`;
    const second = `${dir}/second.json`;
    const a = await writeCollection(dir, "a.json", [
      square("a", 0, 0, 2, { properties: { name: "alpha" } }),
    ]);
    const b = await writeCollection(dir, "b.json", [square("b", 1, 1, 2)]);
    const c = await writeCollection(dir, "c.json", [square("c", 0.5, 0.5, 3)]);

    const one = await runOp(intersectionCommand, { input: [a, b] }, first);
    assertEquals(newFeature(one.output).properties.sources, [
      { id: "a", properties: { name: "alpha" } },
      { id: "b" },
    ]);

    const two = await runOp(
      intersectionCommand,
      { input: [`${first}#intersection:a+b`, c] },
      second,
    );
    assertEquals(newFeature(two.output).properties.sources, [
      { id: "a", properties: { name: "alpha" } },
      { id: "b" },
      { id: "intersection:a+b" },
      { id: "c" },
    ]);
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
    const { output, summary } = await runOp(
      withinCommand,
      { input: [subject], region: [region] },
      out,
    );
    assertEquals(featureIds(output), ["inside", "boundary"]);
    assertEquals(summary, {
      pointFeatures: 5,
      kept: 2,
      dropped: 3,
      outputFile: out,
    });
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
    const { output } = await runOp(
      withinCommand,
      { input: [subject], region: [`${regions}#west`, `${regions}#east`] },
      out,
    );
    assertEquals(featureIds(output), ["in-west", "in-east"]);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("within's output says which regions it was filtered by", async (t) => {
  const dir = await Deno.makeTempDir();
  try {
    const out = `${dir}/out.json`;

    await t.step("the region files are sources too", async () => {
      const region = await writeCollection(
        dir,
        "region.json",
        [square("r", 0, 0, 10)],
        { name: "regions" },
      );
      const subject = await writeCollection(
        dir,
        "points.json",
        [point("inside", [5, 5])],
        { name: "points" },
      );
      const { output } = await runOp(
        withinCommand,
        { input: [subject], region: [region] },
        out,
      );
      assertEquals(output.sources, [{ name: "points" }, { name: "regions" }]);
    });

    await t.step("a file that is both is listed once", async () => {
      const map = await writeCollection(
        dir,
        "map.json",
        [square("area", 0, 0, 10), point("inside", [5, 5])],
        { name: "map" },
      );
      const { output } = await runOp(
        withinCommand,
        { input: [map], region: [`${map}#area`] },
        out,
      );
      assertEquals(featureIds(output), ["inside"]);
      assertEquals(output.sources, [{ name: "map" }]);
    });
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

Deno.test("merge names the option a wrong command line got wrong", async (t) => {
  await t.step("a bare --input is refused by name", () => {
    assertEquals(argsIssues(mergeCommand, { input: [true] }), [
      "option --input requires a value",
    ]);
  });

  await t.step("no --input at all asks for one", () => {
    assertEquals(argsIssues(mergeCommand, {}), [
      "expected at least one --input (-i) option",
    ]);
  });

  await t.step("an unknown option is named as typed", () => {
    assertEquals(argsIssues(mergeCommand, { inputs: ["a.json"] }), [
      'Unrecognized key: "inputs"',
    ]);
  });
});

Deno.test("union names the option a wrong command line got wrong", async (t) => {
  await t.step("a bare --input is refused by name", () => {
    assertEquals(argsIssues(unionCommand, { input: [true] }), [
      "option --input requires a value",
    ]);
  });

  await t.step("one region is not an operation", () => {
    assertEquals(argsIssues(unionCommand, { input: ["a.json"] }), [
      "expected at least two --input (-i) options",
    ]);
  });

  await t.step("an empty region id is refused", () => {
    assertEquals(argsIssues(unionCommand, { input: ["a.json#", "b.json"] }), [
      "region id must not be empty",
    ]);
  });
});

Deno.test("within names the option a wrong command line got wrong", async (t) => {
  await t.step("a bare --region is refused by name", () => {
    assertEquals(
      argsIssues(withinCommand, { input: ["points.json"], region: [true] }),
      ["option --region requires a value"],
    );
  });

  await t.step("a bare --input is refused by name", () => {
    assertEquals(
      argsIssues(withinCommand, { input: [true], region: ["region.json"] }),
      ["option --input requires a value"],
    );
  });

  await t.step("both missing options are named at once", () => {
    assertEquals(argsIssues(withinCommand, {}), [
      "missing required option --input (-i)",
      "expected at least one --region (-r) option",
    ]);
  });

  await t.step("a second --input is refused", () => {
    assertEquals(
      argsIssues(withinCommand, {
        input: ["a.json", "b.json"],
        region: ["region.json"],
      }),
      ["option --input may only be given once"],
    );
  });
});
