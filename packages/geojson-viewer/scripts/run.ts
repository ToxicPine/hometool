import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFeatureCollectionFile } from "../src/server/geojson.server.ts";

const [, , serverMode, ...inputArguments] = process.argv;
const packageDirectory = fileURLToPath(new URL("..", import.meta.url));

if (serverMode !== "dev" && serverMode !== "start") {
  console.error("error: internal runner mode must be 'dev' or 'start'");
  process.exit(2);
}
if (inputArguments.length !== 1) {
  console.error(
    `error: expected exactly one <feature-collection.geojson> argument\n` +
      `usage: npm run ${serverMode} -- <feature-collection.geojson>`,
  );
  process.exit(2);
}

const commandWorkingDirectory = process.env.INIT_CWD ?? process.cwd();
const featureCollectionPath = resolve(
  commandWorkingDirectory,
  inputArguments[0],
);

try {
  await readFeatureCollectionFile(featureCollectionPath);
} catch (error: unknown) {
  console.error(
    `error: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(2);
}

const serverEntryPath = serverMode === "dev"
  ? resolve(packageDirectory, "node_modules/vite/bin/vite.js")
  : resolve(packageDirectory, ".output/server/index.mjs");
if (!existsSync(serverEntryPath)) {
  console.error(
    serverMode === "start"
      ? "error: production build not found; run 'npm run build' first"
      : "error: dependencies not found; run 'npm install' first",
  );
  process.exit(1);
}

const serverProcess = spawn(process.execPath, [
  serverEntryPath,
  ...(serverMode === "dev" ? ["dev"] : []),
], {
  cwd: packageDirectory,
  env: {
    // /api/points/:id serves every property in the file, so the map is for
    // this machine unless HOST says otherwise.
    HOST: "127.0.0.1",
    ...process.env,
    HOMETOOL_GEOJSON_PATH: featureCollectionPath,
  },
  stdio: "inherit",
});

serverProcess.once("error", (error) => {
  console.error(`error: could not start map server: ${error.message}`);
  process.exit(1);
});
serverProcess.once("exit", (code, signal) => {
  if (signal !== null) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 1);
  }
});
