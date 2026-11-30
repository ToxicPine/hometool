import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFeatureCollectionFile } from "../src/server/geojson.server.ts";

const [serverMode, ...rawInputArguments] = process.argv.slice(2);
const inputArguments =
  rawInputArguments[0] === "--"
    ? rawInputArguments.slice(1)
    : rawInputArguments;
const packageDirectory = fileURLToPath(new URL("..", import.meta.url));
if (
  (serverMode !== "dev" && serverMode !== "start") ||
  inputArguments.length !== 1
) {
  console.error(
    "error: expected exactly one <feature-collection.geojson> argument\nusage: bun run <dev|start> <feature-collection.geojson>",
  );
  process.exit(2);
}
const featureCollectionPath = resolve(process.cwd(), inputArguments[0]);
try {
  await readFeatureCollectionFile(featureCollectionPath);
} catch (error) {
  console.error(
    `error: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(2);
}
const entry = resolve(packageDirectory, ".output/server/index.mjs");
if (serverMode === "start") {
  try {
    await stat(entry);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      console.error(
        "error: production build not found; run 'bun run build' first",
      );
      process.exit(1);
    }
    throw error;
  }
}
const child = Bun.spawn({
  cmd: [
    process.execPath,
    ...(serverMode === "dev" ? ["run", "dev:server"] : [entry]),
  ],
  cwd: packageDirectory,
  env: {
    ...process.env,
    HOST: process.env.HOST ?? "127.0.0.1",
    HOMETOOL_GEOJSON_PATH: featureCollectionPath,
  },
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
});
// Forward termination to the server when the wrapper is stopped by a shell.
const onInterrupt = () => child.kill("SIGINT");
const onTerminate = () => child.kill("SIGTERM");
process.on("SIGINT", onInterrupt);
process.on("SIGTERM", onTerminate);
try {
  process.exitCode = await child.exited;
} finally {
  process.off("SIGINT", onInterrupt);
  process.off("SIGTERM", onTerminate);
}
