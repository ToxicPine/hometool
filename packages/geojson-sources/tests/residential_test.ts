import type { Fetch } from "@hometool/misc/fetch";
import { test } from "bun:test";
import { readFile, rm } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { assertEquals, assertStringIncludes } from "../../../tests/assert.ts";
import { executeCommandLine } from "@hometool/cli/main";
import type { CommandDescriptor } from "@hometool/cli/command";
import { createResidentialCommand } from "../commands/residential.ts";

function collect(chunks: string[]) {
  return new WritableStream<Uint8Array>({
    write(chunk) {
      chunks.push(new TextDecoder().decode(chunk));
    },
  }).getWriter();
}

async function run(
  command: CommandDescriptor,
  argv: string[],
  environment: Record<string, string> = {},
) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await executeCommandLine({
    programName: "geojson-sources",
    commands: { residential: command },
    argv: ["residential", ...argv],
    readEnvironment: () => environment,
    signal: new AbortController().signal,
    stdout: collect(stdout),
    stderr: collect(stderr),
  });
  return { code, stdout: stdout.join(""), stderr: stderr.join("") };
}

test("residential uses shared option and error conventions", async () => {
  const command = createResidentialCommand(() => {
    throw new Error("fetch should not run");
  });
  const missing = await run(command, ["out.geojson"]);
  assertEquals(missing.code, 2);
  assertStringIncludes(missing.stderr, "--city: missing required option");

  const unsupported = await run(command, ["--city", "Leeds", "out.geojson"]);
  assertEquals(unsupported.code, 2);
  assertStringIncludes(
    unsupported.stderr,
    "only London is currently supported",
  );
});

test("residential retries transient Overpass failures", async () => {
  const statuses = [503, 429, 503];
  const requests: string[] = [];
  const fetcher: Fetch = (input) => {
    requests.push(String(input));
    return Promise.resolve(
      new Response("unavailable", {
        status: statuses.shift()!,
      }),
    );
  };
  const command = createResidentialCommand(fetcher, {
    minTimeout: 1,
    jitter: 0,
  });
  const result = await run(command, ["--city", "London", "out.geojson"], {
    OVERPASS_API_URL: "https://overpass.example.test/api",
  });
  assertEquals(requests, [
    "https://overpass.example.test/api",
    "https://overpass.example.test/api",
    "https://overpass.example.test/api",
  ]);
  assertEquals(result.code, 1);
  assertEquals(
    JSON.parse(result.stderr).message,
    "Overpass request failed with status 503",
  );
});

test("residential writes one stable, attributed feature", async () => {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    const output = `${dir}/residential.geojson`;
    const overpass = {
      version: 0.6,
      elements: [
        { type: "node", id: 1, lat: 51.5, lon: -0.2 },
        { type: "node", id: 2, lat: 51.5, lon: -0.1 },
        { type: "node", id: 3, lat: 51.6, lon: -0.1 },
        { type: "node", id: 4, lat: 51.6, lon: -0.2 },
        {
          type: "way",
          id: 10,
          nodes: [1, 2, 3, 4, 1],
          tags: { landuse: "residential" },
        },
      ],
    };
    const command = createResidentialCommand(() =>
      Promise.resolve(Response.json(overpass)),
    );
    const result = await run(command, ["-c", "london", output]);
    assertEquals(result, { code: 0, stdout: "", stderr: "" });

    const collection = JSON.parse(await readFile(output, "utf8"));
    assertEquals(collection.features.length, 1);
    assertEquals(collection.features[0].id, "osm:landuse:residential:london");
    assertEquals(collection.features[0].geometry.type, "Polygon");
    assertEquals(collection.sources[0].license, "ODbL 1.0");
  } finally {
    await rm(dir, { recursive: true });
  }
});
