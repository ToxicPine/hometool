import { createServerFn } from "@tanstack/react-start";
import { getFeatureStore } from "./server/store.server.ts";

export const getMapBootstrap = createServerFn({ method: "GET" }).handler(
  async () => (await getFeatureStore()).bootstrap,
);
