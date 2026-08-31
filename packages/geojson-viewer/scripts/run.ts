import { fromFileUrl, resolve } from "@std/path";
import { readFeatureCollectionFile } from "../src/server/geojson.server.ts";

const [serverMode, ...rawInputArguments] = Deno.args;
const inputArguments = rawInputArguments[0] === "--"
  ? rawInputArguments.slice(1)
  : rawInputArguments;
const packageDirectory = fromFileUrl(new URL("..", import.meta.url));

if (serverMode !== "dev" && serverMode !== "start") {
  console.error("error: internal runner mode must be 'dev' or 'start'");
  Deno.exit(2);
}
if (inputArguments.length !== 1) {
  console.error(
    `error: expected exactly one <feature-collection.geojson> argument\n` +
      `usage: deno task ${serverMode} <feature-collection.geojson>`,
  );
  Deno.exit(2);
}

const featureCollectionPath = resolve(
  Deno.cwd(),
  inputArguments[0],
);

try {
  await readFeatureCollectionFile(featureCollectionPath);
} catch (error: unknown) {
  console.error(
    `error: ${error instanceof Error ? error.message : String(error)}`,
  );
  Deno.exit(2);
}

const productionServerEntryPath = resolve(
  packageDirectory,
  ".output/server/index.mjs",
);
if (serverMode === "start") {
  try {
    await Deno.stat(productionServerEntryPath);
  } catch (error: unknown) {
    if (error instanceof Deno.errors.NotFound) {
      console.error(
        "error: production build not found; run 'deno task build' first",
      );
      Deno.exit(1);
    }
    throw error;
  }
}

let serverProcess: Deno.ChildProcess;
try {
  serverProcess = new Deno.Command(Deno.execPath(), {
    args: serverMode === "dev"
      ? ["task", "dev:server"]
      : ["run", "--no-config", "-A", productionServerEntryPath],
    cwd: packageDirectory,
    env: {
      // /api/points/:id serves every property in the file, so the map is for
      // this machine unless HOST says otherwise.
      HOST: Deno.env.get("HOST") ?? "127.0.0.1",
      HOMETOOL_GEOJSON_PATH: featureCollectionPath,
    },
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  }).spawn();
} catch (error: unknown) {
  console.error(
    `error: could not start map server: ${
      error instanceof Error ? error.message : String(error)
    }`,
  );
  Deno.exit(1);
}

const status = await serverProcess.status;
if (status.signal !== null) {
  Deno.kill(Deno.pid, status.signal);
}
Deno.exit(status.code);
