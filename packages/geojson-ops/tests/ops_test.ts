import { test } from "bun:test";
import { readFile, rm, writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  assert,
  assertEquals,
  assertMatch,
  assertRejects,
} from "../../../tests/assert.ts";
import type { CommandDescriptor } from "@hometool/cli/command";
import { CliError } from "@hometool/cli/error";
import { mergeCommand } from "../commands/merge.ts";
import {
  intersectionCommand,
  unionCommand,
} from "../commands/region_operation.ts";
import { selectCommand } from "../commands/select.ts";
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
      coordinates: [
        [
          [west, south],
          [west + size, south],
          [west + size, south + size],
          [west, south + size],
          [west, south],
        ],
      ],
    },
    ...extra,
  };
}

function point(
  id: string,
  coordinates: number[],
  properties: Record<string, unknown> = {},
) {
  return {
    type: "Feature",
    id,
    properties,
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
  await writeFile(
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
}

// Runs a command the way the CLI runner would, against real temp files.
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
  assertEquals(out.join(""), "", "a successful command says nothing on stdout");
  assertEquals(err.join(""), "", "a successful command says nothing on stderr");
  return {
    output: JSON.parse(await readFile(outputFile, "utf8")),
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

test.each([
  "features from every input survive",
  "one input is a normalising pass, not an error",
  "the same file twice is refused, not deduped",
  "a duplicate feature id across files is refused",
  "re-merging an output keeps sources flat",
])("merge combines features and refuses clashes: %s", async (caseName) => {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const a = await writeCollection(dir, "a.json", [point("p1", [0, 0])], {
      name: "first",
    });
    const b = await writeCollection(dir, "b.json", [point("p2", [1, 1])]);
    const out = `${dir}/out.json`;

    if (caseName === "features from every input survive") {
      const { output } = await runOp(mergeCommand, { input: [a, b] }, out);
      assertEquals(featureIds(output), ["p1", "p2"]);
      assertEquals(output.sources, [{ name: "first" }]);
    }

    if (caseName === "one input is a normalising pass, not an error") {
      const { output } = await runOp(mergeCommand, { input: [a] }, out);
      assertEquals(featureIds(output), ["p1"]);
    }

    if (caseName === "the same file twice is refused, not deduped") {
      await assertRejects(
        () => runOp(mergeCommand, { input: [a, a] }, out),
        CliError,
        "given more than once",
      );
    }

    if (caseName === "a duplicate feature id across files is refused") {
      const c = await writeCollection(dir, "c.json", [point("p1", [2, 2])]);
      await assertRejects(
        () => runOp(mergeCommand, { input: [a, c] }, out),
        CliError,
        'duplicate feature id "p1"',
      );
    }

    if (caseName === "re-merging an output keeps sources flat") {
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
    }
  } finally {
    await rm(dir, { recursive: true });
  }
});

test.each([
  "overlapping squares yield their shared area",
  "disjoint squares are an error, not an empty shape",
])(
  "intersection replaces regions and refuses a null result: %s",
  async (caseName) => {
    const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
    try {
      const out = `${dir}/out.json`;
      const a = await writeCollection(dir, "a.json", [
        square("a", 0, 0, 2),
        point("keep-me", [9, 9]),
      ]);
      const b = await writeCollection(dir, "b.json", [square("b", 1, 1, 2)]);

      if (caseName === "overlapping squares yield their shared area") {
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
      }

      if (caseName === "disjoint squares are an error, not an empty shape") {
        const far = await writeCollection(dir, "far.json", [
          square("far", 10, 10, 1),
        ]);
        await assertRejects(
          () => runOp(intersectionCommand, { input: [`${a}#a`, far] }, out),
          CliError,
          "do not intersect",
        );
      }
    } finally {
      await rm(dir, { recursive: true });
    }
  },
);

test("union combines the selected regions", async () => {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const out = `${dir}/out.json`;
    const a = await writeCollection(dir, "a.json", [square("a", 0, 0, 2)]);
    const b = await writeCollection(dir, "b.json", [square("b", 1, 0, 2)]);
    const { output } = await runOp(unionCommand, { input: [a, b] }, out);
    assertEquals(featureIds(output), ["union:a+b"]);
    const xs = newFeature(output).geometry.coordinates[0][0].map(([x]) => x);
    assertEquals([Math.min(...xs), Math.max(...xs)], [0, 3]);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test.each([
  "a re-run writes the same file, byte for byte",
  "the order the regions came in is not part of it",
  "other regions give another id",
  "the operation is part of it",
  'an id containing "+" cannot forge another pair',
  "unwieldy id lists collapse to a stable hash",
  "an id another feature already holds is refused",
])(
  "the new feature's id is derived from what produced it: %s",
  async (caseName) => {
    const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
    try {
      const a = await writeCollection(dir, "a.json", [square("a", 0, 0, 2)]);
      const b = await writeCollection(dir, "b.json", [square("b", 1, 0, 2)]);
      const c = await writeCollection(dir, "c.json", [square("c", 1, 0, 2)]);

      const out = `${dir}/out.json`;
      const other = `${dir}/other.json`;

      if (caseName === "a re-run writes the same file, byte for byte") {
        await runOp(unionCommand, { input: [a, b] }, out);
        await runOp(unionCommand, { input: [a, b] }, other);
        assertEquals(
          await readFile(out, "utf8"),
          await readFile(other, "utf8"),
        );
      }

      if (caseName === "the order the regions came in is not part of it") {
        const first = await runOp(unionCommand, { input: [a, b] }, out);
        const again = await runOp(unionCommand, { input: [b, a] }, other);
        assertEquals(newFeature(first.output).id, "union:a+b");
        assertEquals(newFeature(again.output).id, "union:a+b");
      }

      if (caseName === "other regions give another id") {
        const { output } = await runOp(unionCommand, { input: [a, c] }, out);
        assertEquals(newFeature(output).id, "union:a+c");
      }

      if (caseName === "the operation is part of it") {
        const { output } = await runOp(
          intersectionCommand,
          { input: [a, b] },
          out,
        );
        assertEquals(newFeature(output).id, "intersection:a+b");
      }

      if (caseName === 'an id containing "+" cannot forge another pair') {
        // Without percent-encoding, consuming the single region "a+b" would
        // derive the same id as consuming the pair a, b.
        const forged = await writeCollection(dir, "forged.json", [
          square("a+b", 0, 0, 2),
          square("c", 1, 0, 2),
        ]);
        const { output } = await runOp(
          unionCommand,
          { input: [`${forged}#a+b`, `${forged}#c`] },
          out,
        );
        assertEquals(newFeature(output).id, "union:a%2Bb+c");
      }

      if (caseName === "unwieldy id lists collapse to a stable hash") {
        const west = "w".repeat(40);
        const east = "e".repeat(40);
        const long = await writeCollection(dir, "long.json", [
          square(west, 0, 0, 2),
          square(east, 1, 0, 2),
        ]);
        const inputs = { input: [`${long}#${west}`, `${long}#${east}`] };
        const first = await runOp(unionCommand, inputs, out);
        const again = await runOp(unionCommand, inputs, other);
        const firstId = newFeature(first.output).id;
        assertMatch(String(firstId), /^union:[0-9a-f]{12}$/);
        assertEquals(newFeature(again.output).id, firstId);
      }

      if (caseName === "an id another feature already holds is refused") {
        const taken = await writeCollection(dir, "taken.json", [
          square("a", 0, 0, 2),
          square("b", 1, 0, 2),
          point("union:a+b", [9, 9]),
        ]);
        await assertRejects(
          () =>
            runOp(unionCommand, { input: [`${taken}#a`, `${taken}#b`] }, out),
          CliError,
          'feature "union:a+b" already exists',
        );
      }
    } finally {
      await rm(dir, { recursive: true });
    }
  },
);

test("chaining operations keeps the consumed regions flat", async () => {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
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
    await rm(dir, { recursive: true });
  }
});

test("within filters selected point types against its regions", async () => {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const out = `${dir}/out.json`;
    const boundary = await writeCollection(dir, "region.json", [
      square("r", 0, 0, 10),
    ]);
    const subject = await writeCollection(dir, "points.json", [
      point("inside", [5, 5], { type: "Property" }),
      point("boundary", [0, 5], { type: "Property" }),
      point("outside", [15, 5], { type: "Property" }),
      point("other-type", [5, 5], { type: "Place" }),
      {
        type: "Feature",
        id: "straddling",
        properties: { type: "Property" },
        geometry: {
          type: "MultiPoint",
          coordinates: [
            [5, 5],
            [15, 5],
          ],
        },
      },
      {
        type: "Feature",
        id: "empty",
        properties: { type: "Property" },
        geometry: { type: "MultiPoint", coordinates: [] },
      },
      square("not-a-point", 1, 1, 1),
    ]);
    const { output } = await runOp(
      withinCommand,
      {
        input: [subject],
        region: [boundary],
        include: ["point:Property"],
      },
      out,
    );
    assertEquals(featureIds(output), ["inside", "boundary"]);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test("within unions several regions before filtering", async () => {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const out = `${dir}/out.json`;
    const boundaries = await writeCollection(dir, "regions.json", [
      square("west", 0, 0, 5),
      square("east", 5, 0, 5),
    ]);
    const subject = await writeCollection(dir, "features.json", [
      point("in-west", [1, 1], { type: "Place" }),
      point("in-east", [9, 1], { type: "Place" }),
      point("outside", [11, 1], { type: "Place" }),
      square("spans-both", 4, 1, 2, { properties: { type: "Area" } }),
      square("touches-boundary", 0, 2, 2, {
        properties: { type: "Area" },
      }),
      square("partly-outside", 9, 1, 2, {
        properties: { type: "Area" },
      }),
      square("other-region-type", 1, 1, 1, {
        properties: { type: "District" },
      }),
      {
        type: "Feature",
        id: "multi-inside",
        properties: { type: "Area" },
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [1, 1],
                [2, 1],
                [2, 2],
                [1, 2],
                [1, 1],
              ],
            ],
            [
              [
                [7, 1],
                [8, 1],
                [8, 2],
                [7, 2],
                [7, 1],
              ],
            ],
          ],
        },
      },
      {
        type: "Feature",
        id: "multi-straddling",
        properties: { type: "Area" },
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [1, 1],
                [2, 1],
                [2, 2],
                [1, 2],
                [1, 1],
              ],
            ],
            [
              [
                [11, 1],
                [12, 1],
                [12, 2],
                [11, 2],
                [11, 1],
              ],
            ],
          ],
        },
      },
    ]);
    const { output } = await runOp(
      withinCommand,
      {
        input: [subject],
        region: [`${boundaries}#west`, `${boundaries}#east`],
        include: ["point:Place", "region:Area"],
      },
      out,
    );
    assertEquals(featureIds(output), [
      "in-west",
      "in-east",
      "spans-both",
      "touches-boundary",
      "multi-inside",
    ]);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test.each([
  "labels are trimmed and may contain commas or colons",
  "undefined is scoped separately to points and regions",
])(
  "within's tagged selectors support exact labels and untyped features: %s",
  async (caseName) => {
    const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
    try {
      const out = `${dir}/out.json`;
      const boundary = await writeCollection(dir, "region.json", [
        square("r", 0, 0, 10),
      ]);
      const subject = await writeCollection(dir, "features.json", [
        point("rightmove", [1, 1], { type: "Property - Rightmove" }),
        point("cafe", [3, 3], { type: "Food: Drink, Cafe" }),
        point("untyped", [4, 4]),
        point("blank-type", [5, 5], { type: "  " }),
        point("non-string-type", [6, 6], { type: 7 }),
        square("untyped-region", 1, 1, 1),
      ]);

      if (caseName === "labels are trimmed and may contain commas or colons") {
        const { output } = await runOp(
          withinCommand,
          {
            input: [subject],
            region: [boundary],
            include: [
              "point: Property - Rightmove ",
              "point:Food: Drink, Cafe",
            ],
          },
          out,
        );
        assertEquals(featureIds(output), ["rightmove", "cafe"]);
      }

      if (caseName === "undefined is scoped separately to points and regions") {
        const { output } = await runOp(
          withinCommand,
          {
            input: [subject],
            region: [boundary],
            include: ["point:undefined", "region:undefined"],
          },
          out,
        );
        assertEquals(featureIds(output), [
          "untyped",
          "blank-type",
          "non-string-type",
          "untyped-region",
        ]);
      }
    } finally {
      await rm(dir, { recursive: true });
    }
  },
);

test("within validates include selectors against the input", async () => {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const boundary = await writeCollection(dir, "region.json", [
      square("r", 0, 0, 10),
    ]);
    const subject = await writeCollection(dir, "features.json", [
      point("home", [1, 1], { type: "Property" }),
    ]);
    const error = await assertRejects(
      () =>
        runOp(
          withinCommand,
          {
            input: [subject],
            region: [boundary],
            include: ["region:District"],
          },
          `${dir}/out.json`,
        ),
      CliError,
      'unknown include selector "region:District"',
    );
    assert(error instanceof CliError);
    assertEquals(error.exitCode, 2);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test.each([
  "external region files are sources too",
  "one file serving both roles is listed once",
])("within's output records its input and regions: %s", async (caseName) => {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const out = `${dir}/out.json`;

    if (caseName === "external region files are sources too") {
      const boundary = await writeCollection(
        dir,
        "region.json",
        [square("r", 0, 0, 10)],
        { name: "regions" },
      );
      const subject = await writeCollection(
        dir,
        "points.json",
        [point("inside", [5, 5])],
        { name: "input" },
      );
      const { output } = await runOp(
        withinCommand,
        {
          input: [subject],
          region: [boundary],
          include: ["point:undefined"],
        },
        out,
      );
      assertEquals(output.sources, [{ name: "input" }, { name: "regions" }]);
    }

    if (caseName === "one file serving both roles is listed once") {
      const map = await writeCollection(
        dir,
        "map.json",
        [square("area", 0, 0, 10), point("inside", [5, 5])],
        { name: "map" },
      );
      const { output } = await runOp(
        withinCommand,
        {
          input: [map],
          region: [`${map}#area`],
          include: ["point:undefined"],
        },
        out,
      );
      assertEquals(featureIds(output), ["inside"]);
      assertEquals(output.sources, [{ name: "map" }]);
    }
  } finally {
    await rm(dir, { recursive: true });
  }
});

test("region selection errors are usage errors", async () => {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const boundaries = await writeCollection(dir, "regions.json", [
      square("a", 0, 0, 1),
      square("b", 2, 0, 1),
    ]);
    const error = await assertRejects(
      () =>
        runOp(
          withinCommand,
          {
            input: [boundaries],
            region: [boundaries],
            include: ["region:undefined"],
          },
          `${dir}/out.json`,
        ),
      CliError,
      "several region features",
    );
    assert(error instanceof CliError);
    assertEquals(error.exitCode, 2);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test("select keeps explicit region ids and point types without spatial filtering", async () => {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const input = await writeCollection(
      dir,
      "map.json",
      [
        point("outside-home", [100, 100], { type: "Property" }),
        square("central", 0, 0, 10, { properties: { type: "District" } }),
        point("cafe", [1, 1], { type: "Place" }),
        square("east", 10, 0, 10, { properties: { type: "District" } }),
        {
          type: "Feature",
          id: "road",
          properties: { type: "Road" },
          geometry: {
            type: "LineString",
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
        },
      ],
      { name: "original" },
    );
    const { output } = await runOp(
      selectCommand,
      {
        input: [input],
        "region-id": ["central"],
        "point-type": ["Property"],
      },
      `${dir}/out.json`,
    );
    assertEquals(featureIds(output), ["outside-home", "central"]);
    assertEquals(output.sources, [{ name: "original" }]);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test.each([
  "a region-only selection keeps no points",
  "a point-only selection keeps no regions",
])(
  "select treats omitted feature classes as empty allowlists: %s",
  async (caseName) => {
    const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
    try {
      const input = await writeCollection(dir, "map.json", [
        square("central", 0, 0, 10),
        point("typed", [1, 1], { type: "Place" }),
        point("untyped", [2, 2]),
      ]);

      if (caseName === "a region-only selection keeps no points") {
        const { output } = await runOp(
          selectCommand,
          { input: [input], "region-id": ["central"] },
          `${dir}/regions.json`,
        );
        assertEquals(featureIds(output), ["central"]);
      }

      if (caseName === "a point-only selection keeps no regions") {
        const { output } = await runOp(
          selectCommand,
          { input: [input], "point-type": ["undefined"] },
          `${dir}/points.json`,
        );
        assertEquals(featureIds(output), ["untyped"]);
      }
    } finally {
      await rm(dir, { recursive: true });
    }
  },
);

test.each([
  "an unknown region id names the candidates",
  "a point id is not accepted as a region id",
  "an unknown point type names the candidates",
])(
  "select rejects unknown selections as usage errors: %s",
  async (caseName) => {
    const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
    try {
      const input = await writeCollection(dir, "map.json", [
        square("central", 0, 0, 10),
        point("home", [1, 1], { type: "Property" }),
      ]);

      if (caseName === "an unknown region id names the candidates") {
        const error = await assertRejects(
          () =>
            runOp(
              selectCommand,
              { input: [input], "region-id": ["east"] },
              `${dir}/out.json`,
            ),
          CliError,
          'unknown region id "east" (candidates: "central")',
        );
        assert(error instanceof CliError);
        assertEquals(error.exitCode, 2);
      }

      if (caseName === "a point id is not accepted as a region id") {
        await assertRejects(
          () =>
            runOp(
              selectCommand,
              { input: [input], "region-id": ["home"] },
              `${dir}/out.json`,
            ),
          CliError,
          'feature "home" is a Point, not a region',
        );
      }

      if (caseName === "an unknown point type names the candidates") {
        await assertRejects(
          () =>
            runOp(
              selectCommand,
              { input: [input], "point-type": ["Place"] },
              `${dir}/out.json`,
            ),
          CliError,
          'unknown point type "Place" (candidates: "Property")',
        );
      }
    } finally {
      await rm(dir, { recursive: true });
    }
  },
);

test.each([
  "a bare --input is refused by name",
  "no --input at all asks for one",
  "an unknown option is named as typed",
])(
  "merge names the option a wrong command line got wrong: %s",
  async (caseName) => {
    if (caseName === "a bare --input is refused by name") {
      assertEquals(argsIssues(mergeCommand, { input: [true] }), [
        "option --input requires a value",
      ]);
    }

    if (caseName === "no --input at all asks for one") {
      assertEquals(argsIssues(mergeCommand, {}), [
        "expected at least one --input (-i) option",
      ]);
    }

    if (caseName === "an unknown option is named as typed") {
      assertEquals(argsIssues(mergeCommand, { inputs: ["a.json"] }), [
        'Unrecognized key: "inputs"',
      ]);
    }
  },
);

test.each([
  "a bare --input is refused by name",
  "one region is not an operation",
  "an empty region id is refused",
])(
  "union names the option a wrong command line got wrong: %s",
  async (caseName) => {
    if (caseName === "a bare --input is refused by name") {
      assertEquals(argsIssues(unionCommand, { input: [true] }), [
        "option --input requires a value",
      ]);
    }

    if (caseName === "one region is not an operation") {
      assertEquals(argsIssues(unionCommand, { input: ["a.json"] }), [
        "expected at least two --input (-i) options",
      ]);
    }

    if (caseName === "an empty region id is refused") {
      assertEquals(argsIssues(unionCommand, { input: ["a.json#", "b.json"] }), [
        "region id must not be empty",
      ]);
    }
  },
);

test.each([
  "a bare --region is refused by name",
  "a bare --input is refused by name",
  "all missing options are named at once",
  "a second --input is refused",
  "a bare or malformed include selector is refused",
  "at least one include selector is required",
  "-i aliases --include, while --input stays long-form",
  "a normalized selector may not be repeated",
])(
  "within names the option a wrong command line got wrong: %s",
  async (caseName) => {
    if (caseName === "a bare --region is refused by name") {
      assertEquals(
        argsIssues(withinCommand, {
          input: ["map.json"],
          region: [true],
          include: ["point:undefined"],
        }),
        ["option --region requires a value"],
      );
    }

    if (caseName === "a bare --input is refused by name") {
      assertEquals(
        argsIssues(withinCommand, {
          input: [true],
          region: ["region.json"],
          include: ["point:undefined"],
        }),
        ["option --input requires a value"],
      );
    }

    if (caseName === "all missing options are named at once") {
      assertEquals(argsIssues(withinCommand, {}), [
        "missing required option --input",
        "expected at least one --region (-r) option",
        "expected at least one --include (-i) option",
      ]);
    }

    if (caseName === "a second --input is refused") {
      assertEquals(
        argsIssues(withinCommand, {
          input: ["a.json", "b.json"],
          region: ["region.json"],
          include: ["point:undefined"],
        }),
        ["option --input may only be given once"],
      );
    }

    if (caseName === "a bare or malformed include selector is refused") {
      assertEquals(
        argsIssues(withinCommand, {
          input: ["map.json"],
          region: ["region.json"],
          include: [true],
        }),
        ["option --include requires a value"],
      );
      assertEquals(
        argsIssues(withinCommand, {
          input: ["map.json"],
          region: ["region.json"],
          include: ["place:Cafe"],
        }),
        ['option --include must start with "point:" or "region:"'],
      );
      assertEquals(
        argsIssues(withinCommand, {
          input: ["map.json"],
          region: ["region.json"],
          include: ["region:  "],
        }),
        ["option --include region: must name a type"],
      );
    }

    if (caseName === "at least one include selector is required") {
      assertEquals(
        argsIssues(withinCommand, {
          input: ["map.json"],
          region: ["region.json"],
        }),
        ["expected at least one --include (-i) option"],
      );
    }

    if (caseName === "-i aliases --include, while --input stays long-form") {
      assertEquals(withinCommand.options.include.aliases, ["i"]);
      assertEquals("aliases" in withinCommand.options.input, false);
    }

    if (caseName === "a normalized selector may not be repeated") {
      assertEquals(
        argsIssues(withinCommand, {
          input: ["map.json"],
          region: ["region.json"],
          include: ["point:Place", "point: Place "],
        }),
        ["include selector point:Place is repeated"],
      );
    }
  },
);

test.each([
  "it requires at least one kind of selection",
  "bare and blank selectors are refused by name",
  "duplicate selections are refused",
])("select names invalid selection options: %s", async (caseName) => {
  if (caseName === "it requires at least one kind of selection") {
    assertEquals(argsIssues(selectCommand, { input: ["map.json"] }), [
      "expected at least one --region-id (-r) or --point-type (-t) option",
    ]);
  }

  if (caseName === "bare and blank selectors are refused by name") {
    assertEquals(
      argsIssues(selectCommand, {
        input: ["map.json"],
        "region-id": [true],
      }),
      ["option --region-id requires a value"],
    );
    assertEquals(
      argsIssues(selectCommand, {
        input: ["map.json"],
        "point-type": ["  "],
      }),
      ["option --point-type must not be blank"],
    );
  }

  if (caseName === "duplicate selections are refused") {
    assertEquals(
      argsIssues(selectCommand, {
        input: ["map.json"],
        "region-id": ["central", " central "],
      }),
      ['option --region-id repeats "central"'],
    );
  }
});
