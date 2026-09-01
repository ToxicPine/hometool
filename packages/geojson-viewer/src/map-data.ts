import { createServerFn } from "@tanstack/react-start";
import { configuredCrystalRoofDatasets } from "./server/crystalroof.server.ts";
import { getFeatureStore } from "./server/store.server.ts";

// Deliberately not a *.server.ts module: the build denies those to the client
// bundle, and the route imports this one to get the RPC stub. The handler
// body is what stays on the server, not the file.
export const getMapBootstrap = createServerFn({ method: "GET" }).handler(
  async () => ({
    ...(await getFeatureStore()).bootstrap,
    crystalRoofDatasets: configuredCrystalRoofDatasets(),
  }),
);
