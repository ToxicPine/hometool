import { createFileRoute } from "@tanstack/react-router";
import { createPointViewportResponse } from "../server/point-api.server.ts";
import { getFeatureStore } from "../server/store.server.ts";

export const Route = createFileRoute("/api/points")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        createPointViewportResponse(await getFeatureStore(), request.url),
    },
  },
});
