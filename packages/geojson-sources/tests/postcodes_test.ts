import type { Fetch } from "@hometool/misc/fetch";
import { test } from "bun:test";
import { readFile, rm, stat } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  assertEquals,
  assertMatch,
  assertStringIncludes,
} from "../../../tests/assert.ts";
import { executeCommandLine } from "@hometool/cli/main";
import type { CommandDescriptor } from "@hometool/cli/command";
import {
  createPostcodesCommand,
  POSTCODE_POLYGONS_COMMIT,
} from "../commands/postcodes.ts";

function collect(chunks: string[]) {
  return new WritableStream<Uint8Array>({
    write(chunk) {
      chunks.push(new TextDecoder().decode(chunk));
    },
  }).getWriter();
}

async function run(command: CommandDescriptor, argv: string[]) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await executeCommandLine({
    programName: "geojson-sources",
    commands: { postcodes: command },
    argv: ["postcodes", ...argv],
    readEnvironment: () => ({}),
    signal: new AbortController().signal,
    stdout: collect(stdout),
    stderr: collect(stderr),
  });
  return { code, stdout: stdout.join(""), stderr: stderr.join("") };
}

function polygon(offset: number) {
  return {
    type: "Polygon",
    coordinates: [
      [
        [offset, 0],
        [offset + 1, 0],
        [offset + 1, 1],
        [offset, 1],
        [offset, 0],
      ],
    ],
  };
}

function areaDocument(area: string, districts: string[]) {
  return {
    type: "FeatureCollection",
    features: districts.map((name, index) => ({
      type: "Feature",
      properties: { name, description: `${name} postcode district` },
      geometry: polygon(index),
    })),
    sourceMarker: area,
  };
}

function source(
  documents: Record<string, unknown>,
  requests: { url: string; init?: RequestInit }[],
): Fetch {
  return (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    const area = /\/([A-Z]{1,2})\.geojson$/.exec(url)?.[1];
    const document = area === undefined ? undefined : documents[area];
    return Promise.resolve(
      document === undefined
        ? new Response("not found", { status: 404 })
        : Response.json(document),
    );
  };
}

async function withTempDir(
  body: (dir: string) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    await body(dir);
  } finally {
    await rm(dir, { recursive: true });
  }
}

test("an area selector fetches the pinned file and writes one aggregate", async () => {
  await withTempDir(async (dir) => {
    const requests: { url: string; init?: RequestInit }[] = [];
    const command = createPostcodesCommand(
      source(
        {
          HA: areaDocument("HA", ["HA0", "HA1", "HA2"]),
        },
        requests,
      ),
    );
    const output = `${dir}/ha.geojson`;
    const result = await run(command, ["--postcode", "ha", output]);

    assertEquals(result, { code: 0, stdout: "", stderr: "" });
    assertEquals(requests.length, 1);
    assertStringIncludes(requests[0].url, POSTCODE_POLYGONS_COMMIT);
    assertMatch(requests[0].url, /\/geojson\/HA\.geojson$/);
    assertEquals(requests[0].init?.signal instanceof AbortSignal, true);

    const collection = JSON.parse(await readFile(output, "utf8"));
    assertEquals(collection.type, "FeatureCollection");
    assertEquals(collection.features.length, 1);
    assertEquals(collection.features[0].id, "HA");
    assertEquals(collection.features[0].properties, {
      name: "HA",
      description: "HA postcode area",
      postcodeArea: "HA",
      postcodeDistricts: ["HA0", "HA1", "HA2"],
    });
    assertEquals(collection.sources[0].commit, POSTCODE_POLYGONS_COMMIT);
    assertEquals(collection.sources[0].license, "CC BY-SA 3.0");
  });
});

test("district selectors stay separate and each area is fetched once", async () => {
  await withTempDir(async (dir) => {
    const requests: { url: string; init?: RequestInit }[] = [];
    const command = createPostcodesCommand(
      source(
        {
          HA: areaDocument("HA", ["HA1", "HA2", "HA3"]),
          E: areaDocument("E", ["E1", "E2"]),
        },
        requests,
      ),
    );
    const output = `${dir}/districts.geojson`;
    const result = await run(command, [
      "-p",
      "HA2",
      "--postcode",
      "E1",
      "-p=HA1",
      output,
    ]);

    assertEquals(result.code, 0);
    assertEquals(requests.length, 2);
    assertEquals(
      requests.map(({ url }) => /\/([^/]+)\.geojson$/.exec(url)?.[1]),
      ["HA", "E"],
    );
    const collection = JSON.parse(await readFile(output, "utf8"));
    assertEquals(
      collection.features.map((feature: { id: string }) => feature.id),
      ["HA2", "E1", "HA1"],
    );
    assertEquals(
      collection.features[0].properties.description,
      "HA2 postcode district",
    );
    assertEquals(collection.features[0].properties.postcodeArea, "HA");
  });
});

test("postcode selector mistakes are usage errors and make no request", async () => {
  const requests: { url: string; init?: RequestInit }[] = [];
  const command = createPostcodesCommand(source({}, requests));
  const cases = [
    { argv: ["out.geojson"], message: "expected at least one --postcode" },
    {
      argv: ["-p", "HA1 1AA", "out.geojson"],
      message: "must be a UK postcode area or district",
    },
    {
      argv: ["-p", "ha1", "-p", "HA1", "out.geojson"],
      message: "is given more than once",
    },
  ];
  for (const { argv, message } of cases) {
    const result = await run(command, argv);
    assertEquals(result.code, 2);
    assertStringIncludes(result.stderr, message);
  }
  assertEquals(requests, []);
});

test("missing areas and districts produce source-specific failures", async () => {
  await withTempDir(async (dir) => {
    const requests: { url: string; init?: RequestInit }[] = [];
    const command = createPostcodesCommand(
      source(
        {
          HA: areaDocument("HA", ["HA1"]),
        },
        requests,
      ),
    );
    const missingDistrict = await run(command, [
      "-p",
      "HA9",
      `${dir}/district.geojson`,
    ]);
    assertEquals(missingDistrict.code, 1);
    assertEquals(
      JSON.parse(missingDistrict.stderr).message,
      "postcode district HA9 is not present in the pinned source",
    );

    const missingArea = await run(command, ["-p", "ZZ", `${dir}/area.geojson`]);
    assertEquals(missingArea.code, 1);
    assertEquals(
      JSON.parse(missingArea.stderr).message,
      "postcode area ZZ is not present in the pinned source",
    );
  });
});

test("malformed committed data is rejected before a file is written", async () => {
  await withTempDir(async (dir) => {
    const requests: { url: string; init?: RequestInit }[] = [];
    const command = createPostcodesCommand(
      source(
        {
          HA: {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: { name: "HA1" },
                geometry: { type: "Point", coordinates: [0, 0] },
              },
            ],
          },
        },
        requests,
      ),
    );
    const output = `${dir}/bad.geojson`;
    const result = await run(command, ["-p", "HA1", output]);
    assertEquals(result.code, 1);
    assertStringIncludes(result.stderr, "invalid district feature 0");
    assertEquals(await exists(output), false);
  });
});

test("postcodes help documents source granularity", async () => {
  const result = await run(createPostcodesCommand(), ["--help"]);
  assertEquals(result.code, 0);
  assertEquals(result.stderr, "");
  assertStringIncludes(result.stdout, POSTCODE_POLYGONS_COMMIT);
  assertStringIncludes(result.stdout, "Selecting an area such as HA");
  assertStringIncludes(result.stdout, "Full postcodes and postcode sectors");
});

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
