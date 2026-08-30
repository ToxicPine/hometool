import { createFileRoute } from "@tanstack/react-router";
import { createPointDetailResponse } from "../server/point-api.server.ts";
import { getFeatureStore } from "../server/store.server.ts";

export const Route = createFileRoute("/api/points/$id")({
  server: {
    handlers: {
      GET: async ({ params }) =>
        createPointDetailResponse(await getFeatureStore(), params.id),
    },
  },
});
